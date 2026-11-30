/**
 * `/tools/port-check` — is a TCP port reachable?
 *
 * The browser cannot open raw sockets, so the check runs on the server and
 * answers from *its* vantage point — which is what an internal tool wants:
 * "can the app host reach the database box", not "can the internet". The page
 * says so under the form, because the two questions have different answers.
 *
 * Results pile up in a session-local history list, newest first, so a round
 * of "which of these five hosts answers" doesn't mean re-reading one line.
 */

import { useEffect, useState, type FormEvent } from "react";
import { BookOpen, CheckCircle2, CircleAlert, Clock, Info, Loader2, Network, Unplug } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { errorMessage } from "../api/client";
import { tools as toolsApi } from "../api/endpoints";
import { ErrorFlash } from "../components/Flash";
import type { PortCheckResult } from "../api/types";

/** How each outcome is shown: which i18n key, which icon, which colour. */
const STATES = {
  open: { key: "tools.resultOpen", icon: CheckCircle2, className: "text-success" },
  closed: { key: "tools.resultClosed", icon: Unplug, className: "text-destructive" },
  timeout: { key: "tools.resultTimeout", icon: Clock, className: "text-muted-foreground" },
  unreachable: { key: "tools.resultUnreachable", icon: CircleAlert, className: "text-destructive" },
} as const;

/** Familiar assignments from the IANA service-name registry and common products. */
const COMMON_PORTS = [
  { port: "20/21", checkPort: 21, service: "FTP", key: "ftp", transport: "TCP" },
  { port: "22", checkPort: 22, service: "SSH", key: "ssh", transport: "TCP" },
  { port: "23", checkPort: 23, service: "Telnet", key: "telnet", transport: "TCP" },
  { port: "25", checkPort: 25, service: "SMTP", key: "smtp", transport: "TCP" },
  { port: "53", checkPort: 53, service: "DNS", key: "dns", transport: "TCP/UDP" },
  { port: "67/68", checkPort: 67, service: "DHCP", key: "dhcp", transport: "UDP" },
  { port: "80", checkPort: 80, service: "HTTP", key: "http", transport: "TCP" },
  { port: "110", checkPort: 110, service: "POP3", key: "pop3", transport: "TCP" },
  { port: "123", checkPort: 123, service: "NTP", key: "ntp", transport: "UDP" },
  { port: "143", checkPort: 143, service: "IMAP", key: "imap", transport: "TCP" },
  { port: "161", checkPort: 161, service: "SNMP", key: "snmp", transport: "UDP" },
  { port: "194", checkPort: 194, service: "IRC", key: "irc", transport: "TCP" },
  { port: "443", checkPort: 443, service: "HTTPS", key: "https", transport: "TCP" },
  { port: "445", checkPort: 445, service: "SMB", key: "smb", transport: "TCP" },
  { port: "465", checkPort: 465, service: "SMTPS", key: "smtps", transport: "TCP" },
  { port: "554", checkPort: 554, service: "RTSP", key: "rtsp", transport: "TCP/UDP" },
  { port: "587", checkPort: 587, service: "SMTP Submission", key: "submission", transport: "TCP" },
  { port: "873", checkPort: 873, service: "Rsync", key: "rsync", transport: "TCP" },
  { port: "993", checkPort: 993, service: "IMAPS", key: "imaps", transport: "TCP" },
  { port: "995", checkPort: 995, service: "POP3S", key: "pop3s", transport: "TCP" },
  { port: "3306", checkPort: 3306, service: "MySQL", key: "mysql", transport: "TCP" },
  { port: "3389", checkPort: 3389, service: "RDP", key: "rdp", transport: "TCP/UDP" },
  { port: "5432", checkPort: 5432, service: "PostgreSQL", key: "postgresql", transport: "TCP" },
  { port: "5900", checkPort: 5900, service: "VNC", key: "vnc", transport: "TCP" },
  { port: "6379", checkPort: 6379, service: "Redis", key: "redis", transport: "TCP" },
  { port: "8333", checkPort: 8333, service: "Bitcoin", key: "bitcoin", transport: "TCP" },
  { port: "11211", checkPort: 11211, service: "Memcached", key: "memcached", transport: "TCP/UDP" },
  { port: "25565", checkPort: 25565, service: "Minecraft", key: "minecraft", transport: "TCP" },
] as const;

export function PortCheckerPage() {
  const { t } = useTranslation();
  const [host, setHost] = useState("");
  const [port, setPort] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<PortCheckResult[]>([]);

  useEffect(() => {
    document.title = t("docTitle", { page: t("tools.portHeading"), app: t("app.name") });
  }, [t]);

  const check = useMutation({
    mutationFn: ({ host, port }: { host: string; port: number }) => toolsApi.portCheck(host, port),
    onSuccess: (result) => {
      setError(null);
      setHistory((prev) => [result, ...prev].slice(0, 20));
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const portNumber = Number(port);
  const portValid = Number.isInteger(portNumber) && portNumber >= 1 && portNumber <= 65535;
  const incomplete = host.trim() === "" || !portValid;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (incomplete || check.isPending) return;
    check.mutate({ host: host.trim(), port: portNumber });
  }

  return (
    <div className="max-w-2xl">
      <h1>{t("tools.portHeading")}</h1>
      <p className="text-muted-foreground">{t("tools.portSubtitle")}</p>

      <Card className="my-4">
        <CardContent>
          <form onSubmit={onSubmit}>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_9rem] sm:items-end">
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="pc-host">{t("tools.host")}</Label>
                <Input
                  id="pc-host"
                  type="text"
                  autoFocus
                  placeholder={t("tools.hostPlaceholder")}
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                />
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="pc-port">{t("tools.port")}</Label>
                <Input
                  id="pc-port"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="5432"
                  value={port}
                  onChange={(e) => setPort(e.target.value.replace(/\D/g, "").slice(0, 5))}
                />
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="pc-common">{t("tools.commonPort")}</Label>
                <Select value={COMMON_PORTS.some((item) => item.checkPort === portNumber) ? String(portNumber) : ""} onValueChange={setPort}>
                  <SelectTrigger id="pc-common">
                    <SelectValue placeholder={t("tools.chooseCommonPort")} />
                  </SelectTrigger>
                  <SelectContent>
                    {COMMON_PORTS.filter((item) => item.transport !== "UDP").map((item) => (
                      <SelectItem key={`${item.service}-${item.checkPort}`} value={String(item.checkPort)}>
                        {item.service} — {item.port}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button className="w-full" type="submit" disabled={incomplete || check.isPending}>
                {check.isPending && <Loader2 className="animate-spin" />}
                {check.isPending ? t("tools.checking") : t("tools.check")}
              </Button>
            </div>
          </form>
          <p className="mt-3 text-xs text-muted-foreground">{t("tools.vantage")}</p>
        </CardContent>
      </Card>

      <ErrorFlash error={error} />

      <div className="space-y-2.5">
        {history.map((result, i) => {
          const view = STATES[result.state];
          const Icon = view.icon;
          return (
            // Newest first; older entries fade so the fresh answer reads first.
            <Alert key={`${result.host}:${result.port}:${i}`} className={cn(i > 0 && "opacity-70")}>
              <Icon className={view.className} />
              <AlertDescription>
                <span className={cn("font-semibold", view.className)}>
                  {t(view.key, { host: result.host, port: result.port })}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t("tools.resolved", { ip: result.resolved_ip, ms: result.elapsed_ms })}
                </span>
              </AlertDescription>
            </Alert>
          );
        })}
      </div>

      <section className="mt-10 space-y-6" aria-labelledby="port-guide-heading">
        <Card>
          <CardContent className="space-y-6">
            <div>
              <div className="mb-2 flex items-center gap-2">
                <Info className="size-5 text-link" />
                <h2 id="port-guide-heading">{t("tools.whatIsPortChecker")}</h2>
              </div>
              <p className="text-sm leading-6 text-muted-foreground">{t("tools.portCheckerExplanation")}</p>
            </div>
            <div>
              <div className="mb-2 flex items-center gap-2">
                <Network className="size-5 text-link" />
                <h2>{t("tools.portRanges")}</h2>
              </div>
              <dl className="space-y-2 text-sm">
                <div className="flex gap-3">
                  <dt className="w-24 shrink-0 font-mono font-semibold">0–1023</dt>
                  <dd className="text-muted-foreground">{t("tools.wellKnownRange")}</dd>
                </div>
                <div className="flex gap-3">
                  <dt className="w-24 shrink-0 font-mono font-semibold">1024–49151</dt>
                  <dd className="text-muted-foreground">{t("tools.registeredRange")}</dd>
                </div>
                <div className="flex gap-3">
                  <dt className="w-24 shrink-0 font-mono font-semibold">49152–65535</dt>
                  <dd className="text-muted-foreground">{t("tools.dynamicRange")}</dd>
                </div>
              </dl>
            </div>
          </CardContent>
        </Card>

        <div>
          <div className="mb-3 flex items-center gap-2">
            <BookOpen className="size-5 text-link" />
            <h2>{t("tools.commonPortsTitle")}</h2>
          </div>
          <p className="mb-4 max-w-3xl text-sm leading-6 text-muted-foreground">{t("tools.commonPortsHint")}</p>

          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="hidden grid-cols-[5rem_1fr_5.5rem] gap-3 border-b bg-muted/60 px-4 py-2.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase sm:grid">
              <span>{t("tools.port")}</span>
              <span>{t("tools.serviceAndPurpose")}</span>
              <span className="text-right">{t("tools.transport")}</span>
            </div>
            <div className="divide-y">
              {COMMON_PORTS.map((item) => (
                <div key={item.key} className="grid gap-1 px-4 py-3 sm:grid-cols-[5rem_1fr_5.5rem] sm:items-center sm:gap-3">
                  <code className="font-semibold text-foreground">{item.port}</code>
                  <div>
                    <span className="font-semibold">{item.service}</span>
                    <span className="text-sm text-muted-foreground"> — {t(`tools.portDescriptions.${item.key}`)}</span>
                  </div>
                  <span className="w-fit rounded-md bg-secondary px-2 py-1 font-mono text-[11px] font-semibold text-secondary-foreground sm:justify-self-end">
                    {item.transport}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
