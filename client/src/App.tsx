import { useEffect, useState } from "react";
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import {
  REFRESH_INTERVAL_LABEL,
  REFRESH_SCHEDULE,
  REFRESH_SCHEDULE_LABEL,
} from "../../server/src/schedule";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type Report = ApiResponse<typeof api, "listReports">["reports"][number];
type Outcome = Report["outcome"];
type Filter = "all" | Outcome | "needsReview";

const OUTCOME_LABEL: Record<Outcome, string> = {
  success: "成案舉發",
  failure: "不舉發",
  pending: "處理中",
};

const OUTCOME_COLOR: Record<Outcome, string> = {
  success: "var(--success)",
  failure: "var(--failure)",
  pending: "var(--pending)",
};

function formatEmailDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

type RefreshStatus = ApiResponse<typeof api, "listReports">["status"];

// Same states as the SDK's RefreshStatusLine, but the stored instant is
// always shown in Asia/Taipei instead of the viewer's device timezone.
function TaipeiRefreshStatusLine({
  status,
  mutation,
}: {
  status: RefreshStatus | undefined;
  mutation: { isPending: boolean; error: unknown };
}) {
  const until =
    status?.running && status.runningUntil
      ? Date.parse(status.runningUntil)
      : null;
  const [expired, setExpired] = useState(false);
  const attempted = status?.attemptedAt ?? null;
  const [attemptedAtTap, setAttemptedAtTap] = useState<
    string | null | undefined
  >(undefined);
  const pending = mutation.isPending;
  useEffect(() => {
    if (pending) setAttemptedAtTap(attempted);
    // Capture only when the tap starts, not when the status later moves on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);
  useEffect(() => {
    setExpired(false);
    if (until === null) return;
    const timer = setTimeout(
      () => setExpired(true),
      Math.max(0, until - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [until]);

  const className = "text-sm text-[var(--dim)]";
  const updated = status?.asOf
    ? `上次檢查 ${new Intl.DateTimeFormat("zh-TW", {
        timeZone: REFRESH_SCHEDULE.timezone,
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(status.asOf))}`
    : "";
  if (pending || (status?.running && !expired)) {
    return (
      <p className={className} role="status">
        正在檢查 Gmail…
      </p>
    );
  }
  const statusMovedOn =
    attemptedAtTap !== undefined && attempted !== attemptedAtTap;
  const tapError =
    mutation.error instanceof Error && !statusMovedOn
      ? mutation.error.message
      : null;
  const failed = tapError ?? (status?.late ? null : status?.error);
  const error = failed
    ? "上次檢查失敗，顯示的是已整理的紀錄"
    : expired || status?.late
      ? "檢查比平常久，結果到了會自動更新"
      : null;
  if (error) {
    return (
      <p className={className} role="alert">
        {error}
        {updated ? ` ${updated}` : ""}
      </p>
    );
  }
  if (status?.asOf) {
    return <p className={className}>{updated}</p>;
  }
  return null;
}

function Stamp({ report }: { report: Report }) {
  const color = OUTCOME_COLOR[report.outcome];
  const label = report.needsReview ? "待確認" : OUTCOME_LABEL[report.outcome];
  return (
    <span
      className="inline-block shrink-0 -rotate-3 rounded-md border-2 px-2 py-0.5 text-sm font-black tracking-widest"
      style={{ color, borderColor: color }}
    >
      {label}
    </span>
  );
}

function ReportCard({ report }: { report: Report }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["reports"] });

  const [actionError, setActionError] = useState("");
  const setOutcome = useMutation({
    mutationFn: (outcome: Outcome) => api.setOutcome({ id: report.id, outcome }),
    onSuccess: (result) => {
      setActionError(result.ok ? "" : "這筆紀錄已不存在，請重新整理。");
      invalidate();
    },
    onError: (error) =>
      setActionError(
        error instanceof Error && error.message
          ? `修改失敗：${error.message}`
          : "修改失敗，請再試一次。",
      ),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteReport({ id: report.id }),
    onSuccess: (result) => {
      setActionError(result.ok ? "" : "這筆紀錄已不存在，請重新整理。");
      invalidate();
    },
    onError: (error) =>
      setActionError(
        error instanceof Error && error.message
          ? `刪除失敗：${error.message}`
          : "刪除失敗，請再試一次。",
      ),
  });

  const title =
    report.violation ?? report.summary ?? report.emailSubject ?? "交通檢舉案件";
  const emailDate = formatEmailDate(report.emailDate);
  const meta = [
    report.plate ? `車牌 ${report.plate}` : null,
    report.location,
    report.violationTime ? `違規時間 ${report.violationTime}` : null,
  ].filter(Boolean);

  return (
    <article className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 text-base font-bold leading-snug text-[var(--text)] [overflow-wrap:anywhere]">
          {title}
        </h3>
        <Stamp report={report} />
      </div>

      {meta.length > 0 && (
        <p className="mt-2 text-sm leading-relaxed text-[var(--dim)] [overflow-wrap:anywhere]">
          {meta.join(" · ")}
        </p>
      )}
      {report.outcome === "failure" && report.reason && (
        <p className="mt-2 text-sm leading-relaxed text-[var(--text)] [overflow-wrap:anywhere]">
          <span className="font-semibold" style={{ color: "var(--failure)" }}>
            不舉發原因：
          </span>
          {report.reason}
        </p>
      )}
      {report.outcome !== "failure" && report.summary && report.violation && (
        <p className="mt-2 text-sm leading-relaxed text-[var(--dim)] [overflow-wrap:anywhere]">
          {report.summary}
        </p>
      )}
      {report.needsReview && (
        <p className="mt-2 text-sm leading-relaxed text-[var(--dim)] [overflow-wrap:anywhere]">
          結果還無法判定（附件讀不到或證據不足），下次檢查會重新讀取這封信。
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--dim)]">
        {report.agency && (
          <span className="min-w-0 [overflow-wrap:anywhere]">{report.agency}</span>
        )}
        {report.caseNo && (
          <span className="min-w-0 [overflow-wrap:anywhere]">案號 {report.caseNo}</span>
        )}
        {emailDate && (
          <span className="min-w-0 [overflow-wrap:anywhere]">結果信 {emailDate}</span>
        )}
        {report.outcomeManual && <span>已手動修正分類</span>}
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="ml-auto px-2 font-semibold text-[var(--text)] underline decoration-dotted underline-offset-4"
        >
          {open ? "收起" : "詳細"}
        </button>
      </div>

      {open && (
        <div className="mt-3 space-y-3 border-t border-[var(--border)] pt-3 text-sm leading-relaxed text-[var(--text)] [overflow-wrap:anywhere]">
          {report.reason && report.outcome !== "failure" && (
            <p>
              <span className="font-semibold">機關說明：</span>
              {report.reason}
            </p>
          )}
          {report.emailSubject && (
            <p className="text-[var(--dim)]">信件主旨：{report.emailSubject}</p>
          )}
          {report.emailFrom && (
            <p className="text-[var(--dim)]">寄件者：{report.emailFrom}</p>
          )}

          <div>
            <p className="mb-1.5 text-xs font-semibold text-[var(--dim)]">
              分類不對？改成
            </p>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(OUTCOME_LABEL) as Outcome[])
                .filter((o) => o !== report.outcome)
                .map((o) => (
                  <button
                    key={o}
                    type="button"
                    disabled={setOutcome.isPending}
                    onClick={() => setOutcome.mutate(o)}
                    className="rounded-full border px-3 py-1 text-sm font-semibold disabled:opacity-50"
                    style={{ color: OUTCOME_COLOR[o], borderColor: OUTCOME_COLOR[o] }}
                  >
                    {OUTCOME_LABEL[o]}
                  </button>
                ))}
            </div>
            {actionError && (
              <p role="alert" className="mt-1 text-xs" style={{ color: "var(--failure)" }}>
                {actionError}
              </p>
            )}
          </div>

          {confirmDelete ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">確定刪除這筆紀錄？</span>
              <button
                type="button"
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
                className="rounded-full px-3 py-1 text-sm font-bold text-white disabled:opacity-50"
                style={{ backgroundColor: "var(--failure)" }}
              >
                確定刪除
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-full border border-[var(--border)] px-3 py-1 text-sm font-semibold text-[var(--text)]"
              >
                取消
              </button>

            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="text-sm font-semibold underline decoration-dotted underline-offset-4"
              style={{ color: "var(--failure)" }}
            >
              刪除這筆
            </button>
          )}
        </div>
      )}
    </article>
  );
}

type IrrelevantItem = ApiResponse<
  typeof api,
  "listIrrelevant"
>["items"][number];

function IrrelevantRow({ item }: { item: IrrelevantItem }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const restore = useMutation({
    mutationFn: () =>
      api.restoreIrrelevant({ gmailMessageId: item.gmailMessageId }),
    onSuccess: (result) => {
      setError(result.ok ? "" : "這筆判定已不存在，請重新整理。");
      queryClient.invalidateQueries({ queryKey: ["irrelevant"] });
      queryClient.invalidateQueries({ queryKey: ["reports"] });
    },
    onError: (error) =>
      setError(
        error instanceof Error && error.message
          ? `取消失敗：${error.message}`
          : "取消失敗，請再試一次。",
      ),
  });
  const emailDate = formatEmailDate(item.emailDate);
  const decidedAt = formatEmailDate(item.decidedAt);
  return (
    <li className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm leading-relaxed text-[var(--text)] [overflow-wrap:anywhere]">
            {item.reason ?? "未記錄判定原因"}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--dim)] [overflow-wrap:anywhere]">
            {[
              emailDate ? `信件日期 ${emailDate}` : null,
              decidedAt ? `判定日期 ${decidedAt}` : "判定日期未記錄",
              `信件代碼 ${item.gmailMessageId}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {error && (
            <p
              role="alert"
              className="mt-1 text-xs"
              style={{ color: "var(--failure)" }}
            >
              {error}
            </p>
          )}
        </div>
        <button
          type="button"
          disabled={restore.isPending}
          onClick={() => restore.mutate()}
          className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--bg)] px-4 py-1.5 text-sm font-bold text-[var(--text)] disabled:opacity-50"
        >
          {restore.isPending ? "取消中…" : "取消判定，重新檢查"}
        </button>
      </div>
    </li>
  );
}

function IrrelevantSection() {
  const irrelevant = useInfiniteQuery({
    queryKey: ["irrelevant"],
    queryFn: ({ pageParam }) =>
      api.listIrrelevant({ limit: 50, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.hasMore
        ? allPages.reduce((n, page) => n + page.items.length, 0)
        : undefined,
  });
  const total = irrelevant.data?.pages[0]?.total ?? 0;
  const items =
    irrelevant.data?.pages.flatMap((page) => page.items) ?? [];
  if (!irrelevant.isPending && total === 0) return null;
  return (
    <section aria-label="判定無關的信件" className="mt-10">
      <h2 className="text-lg font-bold tabular-nums text-[var(--text)]">
        判定無關的信件 {total > 0 ? `（${total} 封）` : ""}
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
        檢查時被判定與交通檢舉無關的信會列在這裡。若有誤判，取消判定後，
        下次檢查會重新讀取那封信；判定滿 180 天也會自動重新檢查一次。
      </p>
      {irrelevant.isPending && (
        <p className="py-6 text-center text-[var(--dim)]">載入中…</p>
      )}
      {irrelevant.isError && (
        <div className="py-6 text-center">
          <p className="text-[var(--text)]">讀取判定紀錄失敗。</p>
          <button
            type="button"
            onClick={() => irrelevant.refetch()}
            className="mt-3 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 font-bold text-[var(--text)]"
          >
            再試一次
          </button>
        </div>
      )}
      <ul className="mt-4 space-y-3">
        {items.map((item) => (
          <IrrelevantRow key={item.gmailMessageId} item={item} />
        ))}
      </ul>
      {irrelevant.hasNextPage && (
        <div className="pt-3 text-center">
          <button
            type="button"
            disabled={irrelevant.isFetchingNextPage}
            onClick={() => irrelevant.fetchNextPage()}
            className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-2 font-bold tabular-nums text-[var(--text)] disabled:opacity-50"
          >
            {irrelevant.isFetchingNextPage
              ? "載入中…"
              : `載入更多（已顯示 ${items.length} / 共 ${total} 封）`}
          </button>
        </div>
      )}
    </section>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const reports = useInfiniteQuery({
    queryKey: ["reports", filter, debouncedSearch],
    queryFn: ({ pageParam }) =>
      api.listReports({
        limit: 100,
        offset: pageParam,
        filter,
        search: debouncedSearch,
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) =>
      lastPage.hasMore
        ? allPages.reduce((n, page) => n + page.reports.length, 0)
        : undefined,
    refetchInterval: (query) =>
      query.state.data?.pages[0]?.status.running ? 5000 : false,
  });

  const refresh = useMutation({
    mutationFn: () => api.refreshReports({}),
    onError: () => {},
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["reports"] }),
  });

  const data = reports.data?.pages[0];
  const counts = data?.counts ?? {
    total: 0,
    success: 0,
    failure: 0,
    pending: 0,
    needsReview: 0,
  };
  const filteredTotal = data?.filteredTotal ?? 0;
  const decided = counts.success + counts.failure;
  const rate = decided > 0 ? Math.round((counts.success / decided) * 100) : null;
  const running = Boolean(data?.status.running) || refresh.isPending;

  const visible = reports.data?.pages.flatMap((page) => page.reports) ?? [];

  const tabs: { key: Filter; label: string; count: number }[] = [
    { key: "all", label: "全部", count: counts.total },
    { key: "success", label: "成案舉發", count: counts.success },
    { key: "failure", label: "不舉發", count: counts.failure },
    { key: "pending", label: "處理中", count: counts.pending },
    { key: "needsReview", label: "待確認", count: counts.needsReview },
  ];

  return (
    <div className="min-h-dvh-safe bg-[var(--bg)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-4 pb-32">
        {/* 成績單 */}
        <section aria-label="檢舉成績總覽" className="pt-4 sm:pt-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[var(--dim)]">成案率</p>
              <p className="text-5xl font-black leading-none tabular-nums text-[var(--text)] sm:text-6xl">
                {rate === null ? "—" : `${rate}%`}
              </p>
              <p className="mt-2 text-sm text-[var(--dim)]">
                {decided > 0
                  ? `已結案 ${decided} 件，成案 ${counts.success} 件`
                  : "還沒有結案的檢舉"}
              </p>
            </div>
            <dl className="flex gap-5 text-center">
              <div>
                <dt className="text-xs font-semibold" style={{ color: "var(--success)" }}>
                  成案舉發
                </dt>
                <dd className="text-3xl font-black tabular-nums text-[var(--text)]">
                  {counts.success}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold" style={{ color: "var(--failure)" }}>
                  不舉發
                </dt>
                <dd className="text-3xl font-black tabular-nums text-[var(--text)]">
                  {counts.failure}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold" style={{ color: "var(--pending)" }}>
                  處理中
                </dt>
                <dd className="text-3xl font-black tabular-nums text-[var(--text)]">
                  {counts.pending}
                </dd>
              </div>
              {counts.needsReview > 0 && (
                <div>
                  <dt className="text-xs font-semibold" style={{ color: "var(--pending)" }}>
                    待確認
                  </dt>
                  <dd className="text-3xl font-black tabular-nums text-[var(--text)]">
                    {counts.needsReview}
                  </dd>
                </div>
              )}
            </dl>
          </div>

          {decided > 0 && (
            <div
              aria-hidden="true"
              className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-[var(--border)]"
            >
              <div
                style={{
                  width: `${(counts.success / decided) * 100}%`,
                  backgroundColor: "var(--success)",
                }}
              />
              <div
                style={{
                  width: `${(counts.failure / decided) * 100}%`,
                  backgroundColor: "var(--failure)",
                }}
              />
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={running}
              onClick={() => refresh.mutate()}
              className="rounded-full bg-[var(--accent)] px-5 py-2 text-base font-bold text-[var(--on-accent)] disabled:opacity-50"
            >
              {running ? "檢查中…" : "立即檢查新信"}
            </button>
            <TaipeiRefreshStatusLine status={data?.status} mutation={refresh} />
          </div>
          <p className="mt-2 text-xs text-[var(--dim)]">
            {REFRESH_SCHEDULE_LABEL}；檢舉結果信寄到 Gmail 後會整理到這裡。
          </p>
          {data?.scheduleHealth.state === "suspected" && (
            <p
              role="status"
              className="mt-2 rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--dim)] [overflow-wrap:anywhere]"
            >
              疑似排程執行中：連續兩個時段都有 agent 觸發檢查落在排程時間，
              但 delegate 標記未確認為排程。下次排程{" "}
              {formatEmailDate(data.scheduleHealth.nextRunAt)}。
            </p>
          )}
          {data?.scheduleHealth.state === "unknown" && (
            <p className="mt-1 text-xs text-[var(--dim)]">
              等待首次排程執行紀錄，下次排程{" "}
              {formatEmailDate(data.scheduleHealth.nextRunAt)}。
            </p>
          )}
          {data &&
            (data.scheduleHealth.state === "offSchedule" ||
              data.scheduleHealth.state === "overdue") && (
              <p
                role="alert"
                className="mt-2 rounded-[var(--radius)] border px-3 py-2 text-sm [overflow-wrap:anywhere]"
                style={{ color: "var(--pending)", borderColor: "var(--pending)" }}
              >
                {data.scheduleHealth.state === "overdue"
                  ? `自動檢查排程可能已停止：應${REFRESH_SCHEDULE_LABEL}，但最近沒有排程執行紀錄`
                  : `自動檢查排程與設定不一致：應${REFRESH_SCHEDULE_LABEL}，但上次排程不在設定時間執行`}
                {data.scheduleHealth.lastScheduledAt
                  ? `（上次排程執行 ${formatEmailDate(data.scheduleHealth.lastScheduledAt)}）`
                  : ""}
                。請檢查排程 {REFRESH_SCHEDULE.cronJobId}，或先按「立即檢查新信」。
              </p>
            )}
          {data?.lastFailureReason && (
            <p
              role="alert"
              className="mt-2 rounded-[var(--radius)] border px-3 py-2 text-sm [overflow-wrap:anywhere]"
              style={{ color: "var(--failure)", borderColor: "var(--failure)" }}
            >
              上次檢查未完整完成：{data.lastFailureReason}
              。顯示的是已整理的紀錄，下次檢查會重新掃描。
            </p>
          )}
          {data && !data.lastFailureReason && data.retryBacklog > 0 && (
            <p className="mt-2 rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--dim)] [overflow-wrap:anywhere] sm:text-sm">
              {data.status.running
                ? `正在檢查新信；尚有 ${data.retryBacklog} 封待確認信排隊重試，會依配額輪替。`
                : !data.status.asOf
                  ? `尚未完成第一次新信檢查；尚有 ${data.retryBacklog} 封待確認信排隊重試，會依配額輪替。`
                  : data.status.error
                    ? `上次新信檢查未成功；尚有 ${data.retryBacklog} 封待確認信排隊重試，會依配額輪替。`
                    : `新信已檢查完；尚有 ${data.retryBacklog} 封待確認信排隊重試，會依配額輪替，不影響新信檢查。`}
            </p>
          )}
          {data?.lastBackfill &&
            (data.lastBackfill.updated > 0 ||
              data.lastBackfill.skippedKeys > 0) && (
              <p className="mt-2 text-xs text-[var(--dim)]">
                舊資料正規化已自動完成：掃描 {data.lastBackfill.scanned}{" "}
                筆、更新 {data.lastBackfill.updated} 筆。
              </p>
            )}
        </section>

        {/* 篩選與搜尋 */}
        <section aria-label="案件列表" className="mt-5 sm:mt-7">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="依結果篩選">
            {tabs.map((tab) => {
              const active = filter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.key)}
                  className={`rounded-full border px-4 py-1.5 text-sm font-bold tabular-nums ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
                  }`}
                >
                  {tab.label} {tab.count}
                </button>
              );
            })}
          </div>

          {counts.total > 0 && (
            <input
              {...FIELDS.listReports.search}
              type="search"
              aria-label="搜尋案件"
              placeholder="搜尋車牌、違規項目、地點、案號…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="mt-3 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-base text-[var(--text)] placeholder:text-[var(--dim)]"
            />
          )}

          <div className="mt-4 space-y-3">
            {reports.isPending && (
              <p className="py-10 text-center text-[var(--dim)]">載入中…</p>
            )}
            {reports.isError && (
              <div className="py-10 text-center">
                <p className="text-[var(--text)]">讀取紀錄失敗。</p>
                <button
                  type="button"
                  onClick={() => reports.refetch()}
                  className="mt-3 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 font-bold text-[var(--text)]"
                >
                  再試一次
                </button>
              </div>
            )}
            {data && counts.total === 0 && (
              <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] bg-[var(--surface)] px-5 py-10 text-center">
                <p className="text-lg font-bold text-[var(--text)]">
                  還沒有檢舉結果信
                </p>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-[var(--dim)]">
                  空間已建好等新信。之後檢舉結果寄到 Gmail，
                  {REFRESH_INTERVAL_LABEL}自動整理進來，
                  也可以按「立即檢查新信」馬上掃一次。
                </p>
              </div>
            )}
            {data && counts.total > 0 && filteredTotal === 0 && (
              <p className="py-10 text-center text-[var(--dim)]">
                這個分類下沒有符合的案件。
              </p>
            )}
            {visible.map((report) => (
              <ReportCard key={report.id} report={report} />
            ))}
            {reports.hasNextPage && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  disabled={reports.isFetchingNextPage}
                  onClick={() => reports.fetchNextPage()}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-2 font-bold tabular-nums text-[var(--text)] disabled:opacity-50"
                >
                  {reports.isFetchingNextPage
                    ? "載入中…"
                    : `載入更多（已顯示 ${visible.length} / 共 ${filteredTotal} 件）`}
                </button>
              </div>
            )}
          </div>
        </section>

        <IrrelevantSection />
      </main>
    </div>
  );
}
