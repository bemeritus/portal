//! DOCX → editable Q&A preview.
//!
//! A DOCX is a ZIP package. We read only the main document, its styles and its
//! relationships; nothing is extracted to a caller-controlled path. Heading 1
//! becomes the document title, Heading 2 starts a Q&A block, and embedded
//! PNG/JPEG/GIF/WebP images are copied into the normal protected uploads store.

use std::collections::{HashMap, HashSet};
use std::io::{Cursor, Read};
use std::path::Path;

use axum::Json;
use axum::extract::{Multipart, State};
use quick_xml::events::{BytesStart, Event};
use quick_xml::{Reader, XmlVersion};
use serde::Serialize;
use zip::ZipArchive;

use crate::auth::CurrentUser;
use crate::db::AppState;
use crate::error::{ApiError, ApiResult, internal};
use crate::models::QaBlockInput;
use crate::routes::uploads;

const MAX_ARCHIVE_ENTRIES: usize = 1_024;
const MAX_EXPANDED_BYTES: u64 = 512 * 1024 * 1024;
const MAX_XML_BYTES: u64 = 12 * 1024 * 1024;

#[derive(Debug, Serialize)]
pub struct DocxPreview {
    title: String,
    blocks: Vec<QaBlockInput>,
    warnings: Vec<String>,
    images_imported: usize,
}

#[derive(Debug)]
struct ParsedDocx {
    title: String,
    blocks: Vec<QaBlockInput>,
    warnings: Vec<String>,
    images: Vec<EmbeddedImage>,
}

#[derive(Debug)]
struct EmbeddedImage {
    relationship_id: String,
    original_name: String,
    content_type: &'static str,
    data: Vec<u8>,
    alt_text: String,
}

#[derive(Debug, Default)]
struct Paragraph {
    style: Option<String>,
    plain: String,
    markdown: String,
    list: bool,
}

struct ParsedParagraphs {
    paragraphs: Vec<Paragraph>,
    table_seen: bool,
    image_alts: HashMap<String, String>,
}

/// Parse one DOCX and return content for the editor. The document itself is not
/// saved; imported images are, so the returned Markdown can render immediately.
pub async fn preview(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
    mut multipart: Multipart,
) -> ApiResult<Json<DocxPreview>> {
    let (filename, data) = read_docx_field(&mut multipart, state.config.max_docx_bytes).await?;
    let fallback_title = Path::new(&filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Imported document")
        .trim()
        .to_string();

    let parsed = tokio::task::spawn_blocking(move || parse_docx(data, &fallback_title))
        .await
        .map_err(|e| internal("joining the DOCX parser task", e))?
        .map_err(ApiError::BadRequest)?;

    let mut replacements = HashMap::new();
    for image in &parsed.images {
        if image.data.len() > state.config.max_upload_bytes {
            return Err(ApiError::PayloadTooLarge(
                "An embedded image exceeds the size limit".into(),
            ));
        }
        let stored = uploads::store_image(
            &state,
            &user,
            &image.original_name,
            image.content_type,
            &image.data,
        )
        .await?;
        replacements.insert(
            image.relationship_id.clone(),
            format!("![{}]({})", markdown_alt(&image.alt_text), stored.url),
        );
    }

    let blocks = parsed
        .blocks
        .into_iter()
        .map(|mut block| {
            for (rid, markdown) in &replacements {
                block.answer = block.answer.replace(&image_token(rid), markdown);
            }
            block
        })
        .collect();

    Ok(Json(DocxPreview {
        title: parsed.title,
        blocks,
        warnings: parsed.warnings,
        images_imported: replacements.len(),
    }))
}

async fn read_docx_field(multipart: &mut Multipart, max: usize) -> ApiResult<(String, Vec<u8>)> {
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| ApiError::BadRequest(e.body_text()))?
    {
        if field.name() != Some("file") {
            continue;
        }
        let filename = field.file_name().unwrap_or("document.docx").to_string();
        if !filename.to_ascii_lowercase().ends_with(".docx") {
            return Err(ApiError::BadRequest("Only DOCX files are allowed".into()));
        }
        let data = field.bytes().await.map_err(|e| match e.status() {
            axum::http::StatusCode::PAYLOAD_TOO_LARGE => {
                ApiError::PayloadTooLarge("File exceeds the size limit".into())
            }
            _ => ApiError::BadRequest(e.body_text()),
        })?;
        if data.len() > max {
            return Err(ApiError::PayloadTooLarge(
                "File exceeds the size limit".into(),
            ));
        }
        if !data.starts_with(b"PK") {
            return Err(ApiError::BadRequest(
                "The file is not a valid DOCX package".into(),
            ));
        }
        return Ok((filename, data.to_vec()));
    }
    Err(ApiError::BadRequest(
        "No 'file' field in the request".into(),
    ))
}

fn parse_docx(data: Vec<u8>, fallback_title: &str) -> Result<ParsedDocx, String> {
    let mut archive = ZipArchive::new(Cursor::new(data))
        .map_err(|_| "The file is not a valid DOCX package".to_string())?;
    validate_archive(&mut archive)?;

    let document = read_part(&mut archive, "word/document.xml", MAX_XML_BYTES)?;
    let relationships =
        read_optional_part(&mut archive, "word/_rels/document.xml.rels", MAX_XML_BYTES)?;
    let styles = read_optional_part(&mut archive, "word/styles.xml", MAX_XML_BYTES)?;

    let relationship_targets = parse_relationships(&relationships)?;
    let heading_styles = parse_heading_styles(&styles)?;
    let parsed_paragraphs = parse_paragraphs(&document)?;

    let mut warnings = Vec::new();
    if parsed_paragraphs.table_seen {
        warnings.push("tables_plain".into());
    }

    let mut title = String::new();
    let mut preamble = Vec::new();
    let mut blocks = Vec::new();
    let mut current: Option<QaBlockInput> = None;
    let mut referenced_images = HashSet::new();

    for paragraph in parsed_paragraphs.paragraphs {
        let level = heading_level(paragraph.style.as_deref(), &heading_styles);
        let plain = paragraph.plain.trim().to_string();
        if level == Some(1) && title.is_empty() && !plain.is_empty() {
            title = plain;
            continue;
        }
        if level == Some(2) && !plain.is_empty() {
            if let Some(block) = current.take() {
                blocks.push(finish_block(block));
            }
            current = Some(QaBlockInput {
                question: plain,
                answer: String::new(),
            });
            continue;
        }

        let mut line = paragraph.markdown.trim().to_string();
        if line.is_empty() {
            continue;
        }
        collect_image_tokens(&line, &mut referenced_images);
        if paragraph.list {
            line = format!("- {line}");
        } else if let Some(level) = level.filter(|n| *n >= 3) {
            line = format!("{} {line}", "#".repeat(level as usize));
        }
        if let Some(block) = &mut current {
            push_paragraph(&mut block.answer, &line);
        } else {
            preamble.push(line);
        }
    }
    if let Some(block) = current {
        blocks.push(finish_block(block));
    }

    if title.is_empty() {
        title = fallback_title.to_string();
        warnings.push("title_from_filename".into());
    }
    if !preamble.is_empty() {
        let answer = preamble.join("\n\n");
        if blocks.is_empty() {
            blocks.push(QaBlockInput {
                question: title.clone(),
                answer,
            });
            warnings.push("single_block".into());
        } else {
            blocks.insert(
                0,
                QaBlockInput {
                    question: title.clone(),
                    answer,
                },
            );
            warnings.push("preamble_block".into());
        }
    }
    if blocks.is_empty() {
        return Err("The DOCX does not contain importable text".into());
    }

    let mut images = Vec::new();
    for rid in &referenced_images {
        let Some(target) = relationship_targets.get(rid) else {
            warnings.push("image_unresolved".into());
            continue;
        };
        let Some(part_name) = safe_media_part(target) else {
            warnings.push("image_unsafe".into());
            continue;
        };
        let image_data = match read_optional_part(&mut archive, &part_name, MAX_EXPANDED_BYTES)? {
            Some(data) => data,
            None => {
                warnings.push("image_missing".into());
                continue;
            }
        };
        let Some(content_type) = uploads::detected_image_content_type(&image_data) else {
            warnings.push("image_unsupported".into());
            continue;
        };
        images.push(EmbeddedImage {
            relationship_id: rid.clone(),
            original_name: Path::new(target)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("image")
                .to_string(),
            content_type,
            data: image_data,
            alt_text: parsed_paragraphs
                .image_alts
                .get(rid)
                .cloned()
                .unwrap_or_else(|| "image".into()),
        });
    }

    // Unsupported images keep a visible marker rather than disappearing.
    let imported: HashSet<&str> = images
        .iter()
        .map(|image| image.relationship_id.as_str())
        .collect();
    for block in &mut blocks {
        for rid in &referenced_images {
            if !imported.contains(rid.as_str()) {
                block.answer = block.answer.replace(&image_token(rid), "⚠️");
            }
        }
    }

    Ok(ParsedDocx {
        title,
        blocks,
        warnings,
        images,
    })
}

fn validate_archive(archive: &mut ZipArchive<Cursor<Vec<u8>>>) -> Result<(), String> {
    if archive.len() > MAX_ARCHIVE_ENTRIES {
        return Err("The DOCX package contains too many files".into());
    }
    let mut expanded = 0u64;
    for i in 0..archive.len() {
        let file = archive
            .by_index(i)
            .map_err(|_| "The DOCX package is damaged".to_string())?;
        expanded = expanded.saturating_add(file.size());
        if expanded > MAX_EXPANDED_BYTES {
            return Err("The expanded DOCX package is too large".into());
        }
    }
    Ok(())
}

fn read_part(
    archive: &mut ZipArchive<Cursor<Vec<u8>>>,
    name: &str,
    limit: u64,
) -> Result<Vec<u8>, String> {
    read_optional_part(archive, name, limit)?
        .ok_or_else(|| format!("The DOCX package is missing {name}"))
}

fn read_optional_part(
    archive: &mut ZipArchive<Cursor<Vec<u8>>>,
    name: &str,
    limit: u64,
) -> Result<Option<Vec<u8>>, String> {
    let mut file = match archive.by_name(name) {
        Ok(file) => file,
        Err(zip::result::ZipError::FileNotFound) => return Ok(None),
        Err(_) => return Err(format!("Could not read {name} from the DOCX package")),
    };
    if file.size() > limit {
        return Err(format!("DOCX part {name} is too large"));
    }
    let mut data = Vec::with_capacity(file.size() as usize);
    file.read_to_end(&mut data)
        .map_err(|_| format!("Could not decompress {name}"))?;
    Ok(Some(data))
}

fn parse_relationships(xml: &Option<Vec<u8>>) -> Result<HashMap<String, String>, String> {
    let Some(xml) = xml else {
        return Ok(HashMap::new());
    };
    let mut reader = Reader::from_reader(xml.as_slice());
    let mut result = HashMap::new();
    loop {
        match reader.read_event() {
            Ok(Event::Start(e) | Event::Empty(e))
                if local_name(e.name().as_ref()) == "Relationship" =>
            {
                let id = attr(&e, "Id");
                let target = attr(&e, "Target");
                let kind = attr(&e, "Type").unwrap_or_default();
                let external = attr(&e, "TargetMode").is_some_and(|v| v == "External");
                if !external
                    && kind.ends_with("/image")
                    && let (Some(id), Some(target)) = (id, target)
                {
                    result.insert(id, target);
                }
            }
            Ok(Event::Eof) => break,
            Err(_) => return Err("The DOCX relationships XML is malformed".into()),
            _ => {}
        }
    }
    Ok(result)
}

fn parse_heading_styles(xml: &Option<Vec<u8>>) -> Result<HashMap<String, u8>, String> {
    let Some(xml) = xml else {
        return Ok(HashMap::new());
    };
    let mut reader = Reader::from_reader(xml.as_slice());
    let mut result = HashMap::new();
    let mut style_id: Option<String> = None;
    let mut level: Option<u8> = None;
    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) if local_name(e.name().as_ref()) == "style" => {
                style_id = attr(&e, "styleId");
                level = None;
            }
            Ok(Event::Empty(e) | Event::Start(e)) if style_id.is_some() => {
                match local_name(e.name().as_ref()) {
                    "name" => {
                        if let Some(name) = attr(&e, "val") {
                            level = heading_name_level(&name).or(level);
                        }
                    }
                    "outlineLvl" => {
                        if let Some(n) = attr(&e, "val").and_then(|v| v.parse::<u8>().ok()) {
                            level = Some(n.saturating_add(1));
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::End(e)) if local_name(e.name().as_ref()) == "style" => {
                if let (Some(id), Some(level)) = (style_id.take(), level.take()) {
                    result.insert(id, level);
                }
            }
            Ok(Event::Eof) => break,
            Err(_) => return Err("The DOCX styles XML is malformed".into()),
            _ => {}
        }
    }
    Ok(result)
}

fn parse_paragraphs(xml: &[u8]) -> Result<ParsedParagraphs, String> {
    let mut reader = Reader::from_reader(xml);
    let mut paragraphs = Vec::new();
    let mut paragraph: Option<Paragraph> = None;
    let mut in_text = false;
    let mut run_text = String::new();
    let mut bold = false;
    let mut italic = false;
    let mut image_alt: Option<String> = None;
    let mut image_alts = HashMap::new();
    let mut table_seen = false;

    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => match local_name(e.name().as_ref()) {
                "p" => paragraph = Some(Paragraph::default()),
                "r" => {
                    flush_run(&mut paragraph, &mut run_text, bold, italic);
                    bold = false;
                    italic = false;
                }
                "t" => in_text = true,
                "b" => bold = true,
                "i" => italic = true,
                "numPr" => {
                    if let Some(p) = &mut paragraph {
                        p.list = true;
                    }
                }
                "pStyle" => {
                    if let Some(p) = &mut paragraph {
                        p.style = attr(&e, "val");
                    }
                }
                "docPr" => image_alt = image_description(&e),
                "blip" | "imagedata" => add_image(
                    &e,
                    &mut paragraph,
                    &mut run_text,
                    &image_alt,
                    &mut image_alts,
                ),
                "tbl" => table_seen = true,
                _ => {}
            },
            Ok(Event::Empty(e)) => match local_name(e.name().as_ref()) {
                "b" => bold = true,
                "i" => italic = true,
                "tab" => run_text.push_str("    "),
                "br" => run_text.push_str("  \n"),
                "pStyle" => {
                    if let Some(p) = &mut paragraph {
                        p.style = attr(&e, "val");
                    }
                }
                "docPr" => image_alt = image_description(&e),
                "blip" | "imagedata" => add_image(
                    &e,
                    &mut paragraph,
                    &mut run_text,
                    &image_alt,
                    &mut image_alts,
                ),
                _ => {}
            },
            // The reader hands `&amp;`, `&lt;`, `&#169;` and friends over as
            // their own events, so a text event never contains an entity.
            Ok(Event::Text(e)) if in_text => {
                run_text.push_str(&e.xml_content(XmlVersion::Implicit1_0));
            }
            Ok(Event::GeneralRef(e)) if in_text => {
                let malformed = || "The DOCX contains malformed text entities".to_string();
                if let Some(ch) = e.resolve_char_ref().map_err(|_| malformed())? {
                    run_text.push(ch);
                } else {
                    let name = e.xml_content(XmlVersion::Implicit1_0);
                    let resolved = quick_xml::escape::resolve_predefined_entity(&name)
                        .ok_or_else(malformed)?;
                    run_text.push_str(resolved);
                }
            }
            Ok(Event::End(e)) => match local_name(e.name().as_ref()) {
                "t" => in_text = false,
                "r" => flush_run(&mut paragraph, &mut run_text, bold, italic),
                "p" => {
                    flush_run(&mut paragraph, &mut run_text, bold, italic);
                    if let Some(p) = paragraph.take()
                        && (!p.plain.trim().is_empty() || !p.markdown.trim().is_empty())
                    {
                        paragraphs.push(p);
                    }
                    image_alt = None;
                }
                _ => {}
            },
            Ok(Event::Eof) => break,
            Err(_) => return Err("The DOCX document XML is malformed".into()),
            _ => {}
        }
    }
    Ok(ParsedParagraphs {
        paragraphs,
        table_seen,
        image_alts,
    })
}

fn add_image(
    element: &BytesStart<'_>,
    paragraph: &mut Option<Paragraph>,
    run_text: &mut String,
    alt: &Option<String>,
    image_alts: &mut HashMap<String, String>,
) {
    flush_run(paragraph, run_text, false, false);
    // Modern DrawingML uses `r:embed`; older VML pictures use `r:id`.
    let Some(rid) = attr(element, "embed").or_else(|| attr(element, "id")) else {
        return;
    };
    if let Some(p) = paragraph {
        if !p.markdown.is_empty() {
            p.markdown.push(' ');
        }
        let label = alt
            .as_deref()
            .filter(|v| !v.trim().is_empty())
            .unwrap_or("image");
        image_alts
            .entry(rid.clone())
            .or_insert_with(|| label.to_string());
        p.markdown.push_str(&image_token(&rid));
    }
}

fn flush_run(paragraph: &mut Option<Paragraph>, run_text: &mut String, bold: bool, italic: bool) {
    if run_text.is_empty() {
        return;
    }
    if let Some(p) = paragraph {
        p.plain.push_str(run_text);
        let escaped = escape_markdown(run_text);
        match (bold, italic) {
            (true, true) => p.markdown.push_str(&format!("***{escaped}***")),
            (true, false) => p.markdown.push_str(&format!("**{escaped}**")),
            (false, true) => p.markdown.push_str(&format!("*{escaped}*")),
            (false, false) => p.markdown.push_str(&escaped),
        }
    }
    run_text.clear();
}

fn attr(element: &BytesStart<'_>, wanted: &str) -> Option<String> {
    element.attributes().flatten().find_map(|a| {
        (local_name(a.key.as_ref()) == wanted)
            .then(|| {
                a.normalized_value(XmlVersion::Implicit1_0)
                    .ok()
                    .map(|v| v.into_owned())
            })
            .flatten()
    })
}

fn image_description(element: &BytesStart<'_>) -> Option<String> {
    attr(element, "descr")
        .or_else(|| attr(element, "title"))
        .or_else(|| attr(element, "name"))
}

fn local_name(name: &str) -> &str {
    name.rsplit(':').next().unwrap_or(name)
}

fn heading_level(style: Option<&str>, mapped: &HashMap<String, u8>) -> Option<u8> {
    style.and_then(|style| {
        mapped
            .get(style)
            .copied()
            .or_else(|| heading_name_level(style))
    })
}

fn heading_name_level(name: &str) -> Option<u8> {
    let compact: String = name
        .chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect();
    ["heading", "sarlavha", "заголовок"]
        .iter()
        .find_map(|prefix| compact.strip_prefix(prefix))
        .and_then(|n| n.parse::<u8>().ok())
        .filter(|n| (1..=6).contains(n))
}

fn safe_media_part(target: &str) -> Option<String> {
    let normalized = target.replace('\\', "/");
    if normalized.starts_with('/') || normalized.split('/').any(|part| part == "..") {
        return None;
    }
    let part = if normalized.starts_with("word/") {
        normalized
    } else {
        format!("word/{normalized}")
    };
    part.starts_with("word/media/").then_some(part)
}

fn image_token(rid: &str) -> String {
    format!("{{{{docx-image:{rid}}}}}")
}

fn collect_image_tokens(markdown: &str, output: &mut HashSet<String>) {
    let mut rest = markdown;
    while let Some(start) = rest.find("{{docx-image:") {
        rest = &rest[start + "{{docx-image:".len()..];
        let Some(end) = rest.find("}}") else {
            break;
        };
        output.insert(rest[..end].to_string());
        rest = &rest[end + 2..];
    }
}

fn push_paragraph(answer: &mut String, paragraph: &str) {
    if !answer.is_empty() {
        answer.push_str("\n\n");
    }
    answer.push_str(paragraph);
}

fn finish_block(mut block: QaBlockInput) -> QaBlockInput {
    block.question = block.question.trim().to_string();
    block.answer = block.answer.trim().to_string();
    block
}

fn escape_markdown(text: &str) -> String {
    text.replace('\\', "\\\\")
        .replace('*', "\\*")
        .replace('_', "\\_")
        .replace('`', "\\`")
        .replace('[', "\\[")
        .replace(']', "\\]")
}

fn markdown_alt(text: &str) -> String {
    text.replace('\\', "\\\\")
        .replace('[', "\\[")
        .replace(']', "\\]")
}

#[cfg(test)]
mod tests {
    use std::io::{Cursor, Write};

    use zip::write::SimpleFileOptions;

    use super::*;

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nrest";

    fn fixture(document: &str, relationships: Option<&str>, media: Option<&[u8]>) -> Vec<u8> {
        let mut bytes = Cursor::new(Vec::new());
        {
            let mut writer = zip::ZipWriter::new(&mut bytes);
            let options = SimpleFileOptions::default();
            writer.start_file("word/document.xml", options).unwrap();
            writer.write_all(document.as_bytes()).unwrap();
            if let Some(rels) = relationships {
                writer
                    .start_file("word/_rels/document.xml.rels", options)
                    .unwrap();
                writer.write_all(rels.as_bytes()).unwrap();
            }
            if let Some(image) = media {
                writer.start_file("word/media/image1.png", options).unwrap();
                writer.write_all(image).unwrap();
            }
            writer.finish().unwrap();
        }
        bytes.into_inner()
    }

    #[test]
    fn headings_make_title_and_qa_blocks() {
        let xml = r#"<w:document xmlns:w="w"><w:body>
          <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Linux</w:t></w:r></w:p>
          <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>SSH nima?</w:t></w:r></w:p>
          <w:p><w:r><w:t>Masofaviy </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>ulanish</w:t></w:r></w:p>
        </w:body></w:document>"#;
        let parsed = parse_docx(fixture(xml, None, None), "fallback").unwrap();
        assert_eq!(parsed.title, "Linux");
        assert_eq!(parsed.blocks.len(), 1);
        assert_eq!(parsed.blocks[0].question, "SSH nima?");
        assert_eq!(parsed.blocks[0].answer, "Masofaviy **ulanish**");
    }

    #[test]
    fn entities_in_text_survive_the_import() {
        let xml = r#"<w:document xmlns:w="w"><w:body>
          <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Shell &amp; pipes</w:t></w:r></w:p>
          <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>&lt;cmd&gt;?</w:t></w:r></w:p>
          <w:p><w:r><w:t>make &amp;&amp; echo ok &gt; log &#169; &#x41;</w:t></w:r></w:p>
        </w:body></w:document>"#;
        let parsed = parse_docx(fixture(xml, None, None), "fallback").unwrap();
        assert_eq!(parsed.title, "Shell & pipes");
        assert_eq!(parsed.blocks[0].question, "<cmd>?");
        assert_eq!(parsed.blocks[0].answer, "make && echo ok > log © A");
    }

    #[test]
    fn embedded_image_is_kept_at_its_document_position() {
        let xml = r#"<w:document xmlns:w="w" xmlns:r="r" xmlns:a="a" xmlns:wp="wp"><w:body>
          <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Rack</w:t></w:r></w:p>
          <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Qanday?</w:t></w:r></w:p>
          <w:p><w:r><w:t>Oldin</w:t><w:drawing><wp:docPr descr="Sxema"/><a:blip r:embed="rId5"/></w:drawing><w:t>keyin</w:t></w:r></w:p>
        </w:body></w:document>"#;
        let rels = r#"<Relationships><Relationship Id="rId5" Type="http://x/image" Target="media/image1.png"/></Relationships>"#;
        let parsed = parse_docx(fixture(xml, Some(rels), Some(PNG)), "fallback").unwrap();
        assert_eq!(parsed.images.len(), 1);
        assert_eq!(parsed.images[0].alt_text, "Sxema");
        assert!(parsed.blocks[0].answer.contains("Oldin"));
        assert!(parsed.blocks[0].answer.contains("{{docx-image:rId5}}"));
        assert!(parsed.blocks[0].answer.contains("keyin"));
    }

    #[test]
    fn filename_and_one_block_are_safe_fallbacks() {
        let xml = r#"<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>Oddiy matn</w:t></w:r></w:p></w:body></w:document>"#;
        let parsed = parse_docx(fixture(xml, None, None), "manual").unwrap();
        assert_eq!(parsed.title, "manual");
        assert_eq!(parsed.blocks[0].question, "manual");
        assert_eq!(parsed.blocks[0].answer, "Oddiy matn");
        assert_eq!(parsed.warnings.len(), 2);
    }

    #[test]
    fn traversal_relationship_is_rejected() {
        assert_eq!(safe_media_part("../../etc/passwd"), None);
        assert_eq!(
            safe_media_part("media/image.png"),
            Some("word/media/image.png".into())
        );
    }
}
