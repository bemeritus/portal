/**
 * `/templates/categories` — category management (FR-9, FR-24).
 *
 * Deleting is refused by the server while documents or subcategories still
 * reference the category. The server owns that rule and its error message.
 */

import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Plus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { errorMessage } from "../api/client";
import { categories as categoriesApi } from "../api/endpoints";
import { useAuth } from "../auth/AuthContext";
import { ConfirmButton } from "../components/ConfirmButton";
import { ErrorFlash, Flash } from "../components/Flash";
import { Empty, Spinner } from "../components/Loading";
import { Select } from "../components/Select";
import { formatDate } from "../format";
import type { Category } from "../api/types";

export function CategoriesPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [subcategoryNames, setSubcategoryNames] = useState([""]);
  const [createError, setCreateError] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<Category | null>(null);
  const [editingSubcategoryNames, setEditingSubcategoryNames] = useState([""]);

  useEffect(() => {
    document.title = t("docTitle", { page: t("categories.heading"), app: t("app.name") });
  }, [t]);

  const list = useQuery({
    queryKey: ["categories"],
    queryFn: ({ signal }) => categoriesApi.list(signal),
  });

  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["categories"] }),
      // The editor's picker and the users page's matrix are both built from
      // categories, and both are wrong the moment this list changes.
      queryClient.invalidateQueries({ queryKey: ["documents"] }),
    ]);

  const create = useMutation({
    mutationFn: () =>
      categoriesApi.create({
        name,
        parent_id: null,
        subcategory_names: subcategoryNames.map((item) => item.trim()).filter(Boolean),
      }),
    onSuccess: async (category) => {
      const createdSubcategories = subcategoryNames.map((item) => item.trim()).filter(Boolean);
      setName("");
      setSubcategoryNames([""]);
      setCreateError(null);
      setNotice(
        createdSubcategories.length
          ? t("categories.createdWithSubcategories", {
              name: category.name,
              subcategories: createdSubcategories.join(", "),
            })
          : t("categories.created", { name: category.name }),
      );
      await invalidate();
    },
    onError: (e) => setCreateError(errorMessage(e)),
  });

  const update = useMutation({
    mutationFn: (category: Category) =>
      categoriesApi.update(category.id, {
        name: category.name,
        parent_id: category.parent_id,
        subcategory_names:
          category.parent_id === null
            ? editingSubcategoryNames.map((item) => item.trim()).filter(Boolean)
            : [],
      }),
    onSuccess: async () => {
      setEditing(null);
      setEditingSubcategoryNames([""]);
      setRowError(null);
      setNotice(t("categories.saved"));
      await invalidate();
    },
    onError: (e) => setRowError(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => categoriesApi.remove(id),
    onSuccess: async () => {
      setRowError(null);
      setNotice(t("categories.deleted"));
      await invalidate();
    },
    onError: (e) => setRowError(errorMessage(e)),
  });

  function onCreate(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    create.mutate();
  }

  function startEditing(category: Category) {
    setRowError(null);
    setNotice(null);
    setEditingSubcategoryNames([""]);
    setEditing(category);
  }

  return (
    <>
      <h1>{t("categories.heading")}</h1>

      <Card>
        <CardHeader>
          <CardTitle>{t("categories.newCategory")}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={onCreate}>
            <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="cat-name">{t("categories.mainCategory")}</Label>
                <Input
                  id="cat-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="cat-subcategory-0">{t("categories.subcategories")}</Label>
                {subcategoryNames.map((subcategoryName, index) => (
                  <div className="flex gap-2" key={index}>
                    <Input
                      id={`cat-subcategory-${index}`}
                      type="text"
                      value={subcategoryName}
                      placeholder={t("categories.subcategoryPlaceholder")}
                      onChange={(e) =>
                        setSubcategoryNames((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index ? e.target.value : item,
                          ),
                        )
                      }
                    />
                    {subcategoryNames.length > 1 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        aria-label={t("categories.removeSubcategory")}
                        onClick={() =>
                          setSubcategoryNames((current) =>
                            current.filter((_, itemIndex) => itemIndex !== index),
                          )
                        }
                      >
                        <X />
                      </Button>
                    )}
                  </div>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setSubcategoryNames((current) => [...current, ""])}
                >
                  <Plus />
                  {t("categories.addSubcategory")}
                </Button>
                <p className="text-xs text-muted-foreground">{t("categories.subcategoryHint")}</p>
              </div>
              <Button
                className="w-full md:w-auto xl:mt-7"
                type="submit"
                disabled={create.isPending || !name.trim()}
              >
                {create.isPending ? t("common.adding") : t("common.add")}
              </Button>
            </div>
            <ErrorFlash error={createError} />
          </form>
        </CardContent>
      </Card>

      {notice && <Flash kind="ok">{notice}</Flash>}
      <ErrorFlash error={rowError} />

      <h3 className="mt-7 mb-3">{t("categories.allHeading")}</h3>

      {list.isPending ? (
        <Spinner />
      ) : list.error ? (
        <ErrorFlash error={errorMessage(list.error)} />
      ) : list.data.length === 0 ? (
        <Empty title={t("categories.noneTitle")}>
          <p>{t("categories.noneBody")}</p>
        </Empty>
      ) : (
        <Table className="min-w-160">
          <TableHeader>
            <TableRow>
              <TableHead>{t("categories.mainCategory")}</TableHead>
              <TableHead>{t("categories.subcategory")}</TableHead>
              <TableHead>{t("categories.thCreated")}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.data.map((category) =>
              editing?.id === category.id ? (
                <TableRow key={category.id}>
                  <TableCell>
                    {editing.parent_id ? (
                      <Select
                        ariaLabel={t("categories.mainCategory")}
                        value={editing.parent_id}
                        onChange={(value) =>
                          setEditing({ ...editing, parent_id: value || null })
                        }
                        options={list.data
                          .filter(
                            (candidate) =>
                              candidate.parent_id === null && candidate.id !== editing.id,
                          )
                          .map((candidate) => ({
                            value: candidate.id,
                            label: candidate.name,
                          }))}
                      />
                    ) : (
                      <Input
                        type="text"
                        value={editing.name}
                        aria-label={t("categories.mainCategory")}
                        onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      />
                    )}
                  </TableCell>
                  <TableCell>
                    {editing.parent_id ? (
                      <Input
                        type="text"
                        value={editing.name}
                        aria-label={t("categories.subcategory")}
                        onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      />
                    ) : (
                      <div className="space-y-2">
                        {list.data.some((item) => item.parent_id === editing.id) && (
                          <p className="text-xs text-muted-foreground">
                            {t("categories.existingSubcategories", {
                              subcategories: list.data
                                .filter((item) => item.parent_id === editing.id)
                                .map((item) => item.name)
                                .join(", "),
                            })}
                          </p>
                        )}
                        {editingSubcategoryNames.map((subcategoryName, index) => (
                          <div className="flex gap-2" key={index}>
                            <Input
                              type="text"
                              value={subcategoryName}
                              aria-label={t("categories.subcategory")}
                              placeholder={t("categories.subcategoryPlaceholder")}
                              onChange={(e) =>
                                setEditingSubcategoryNames((current) =>
                                  current.map((item, itemIndex) =>
                                    itemIndex === index ? e.target.value : item,
                                  ),
                                )
                              }
                            />
                            {editingSubcategoryNames.length > 1 && (
                              <Button
                                type="button"
                                size="icon"
                                variant="outline"
                                aria-label={t("categories.removeSubcategory")}
                                onClick={() =>
                                  setEditingSubcategoryNames((current) =>
                                    current.filter((_, itemIndex) => itemIndex !== index),
                                  )
                                }
                              >
                                <X />
                              </Button>
                            )}
                          </div>
                        ))}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setEditingSubcategoryNames((current) => [...current, ""])
                          }
                        >
                          <Plus />
                          {t("categories.addSubcategory")}
                        </Button>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDate(category.created_at)}
                  </TableCell>
                  <TableCell>
                    <span className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        type="button"
                        disabled={update.isPending || !editing.name.trim()}
                        onClick={() => update.mutate(editing)}
                      >
                        {t("common.save")}
                      </Button>
                      <Button size="sm" variant="outline" type="button" onClick={() => setEditing(null)}>
                        {t("common.cancel")}
                      </Button>
                    </span>
                  </TableCell>
                </TableRow>
              ) : (
                <TableRow key={category.id}>
                  <TableCell className={category.parent_id ? "text-muted-foreground" : "font-medium"}>
                    {category.parent_name ?? category.name}
                  </TableCell>
                  <TableCell className={category.parent_id ? "font-medium" : "text-muted-foreground"}>
                    {category.parent_id ? category.name : "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDate(category.created_at)}
                  </TableCell>
                  <TableCell>
                    <span className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        type="button"
                        onClick={() => startEditing(category)}
                      >
                        {t("common.rename")}
                      </Button>
                      {category.parent_id === null && (
                        <Button
                          size="sm"
                          variant="outline"
                          type="button"
                          onClick={() => startEditing(category)}
                        >
                          <Plus />
                          {t("categories.addSubcategory")}
                        </Button>
                      )}
                      {/* Deleting a category stays admin-only. */}
                      {user?.is_admin && (
                        <ConfirmButton
                          label={t("common.delete")}
                          confirmLabel={t("common.delete")}
                          pending={remove.isPending}
                          onConfirm={() => {
                            setNotice(null);
                            remove.mutate(category.id);
                          }}
                        />
                      )}
                    </span>
                  </TableCell>
                </TableRow>
              ),
            )}
          </TableBody>
        </Table>
      )}
    </>
  );
}
