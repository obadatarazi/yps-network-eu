import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, FileText, LayoutList, MapPin, Clapperboard, Search } from "lucide-react";
import type { Activity, ActivityFormat, ActivityTheme, Copy, HubId, Lang } from "@/lib/copy";
import {
  activityHubIds,
  activityYear,
  documentedActivities,
} from "@/lib/copy";
import { trackEvent } from "@/lib/umami";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { DownloadButton } from "@/components/motion/download-button";
import { SplitWords } from "@/components/motion/split-words";

type ViewMode = "cinematic" | "compact";

type Props = {
  c: Copy;
  lang: Lang;
  announce: (message: string) => void;
};

const VIEW_KEY = "eyps-journey-view";

function dateParts(dateISO: string | undefined, lang: Lang) {
  if (!dateISO) {
    return {
      day: lang === "ar" ? "قريبًا" : "TBC",
      month: "",
      year: "",
      tbc: true as const,
    };
  }
  const date = new Date(`${dateISO}T12:00:00`);
  const locale = lang === "ar" ? "ar" : "en-GB";
  return {
    day: date.toLocaleDateString(locale, { day: "2-digit" }),
    month: date.toLocaleDateString(locale, { month: "short" }),
    year: date.toLocaleDateString(locale, { year: "numeric" }),
    tbc: false as const,
  };
}

function Chunk({
  index,
  children,
  className = "",
}: {
  index: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`activity-chunk ${className}`} style={{ "--i": index } as CSSProperties}>
      {children}
    </div>
  );
}

function hubTitle(c: Copy, id: HubId) {
  return c.hubs.find((hub) => hub.id === id)?.title ?? id;
}

function Tags({
  event,
  c,
}: {
  event: Activity;
  c: Copy;
}) {
  return (
    <ul className="activity-tags">
      <li className="activity-tag is-format">{c.formatLabel[event.format]}</li>
      {event.themes.map((theme) => (
        <li key={theme} className="activity-tag">
          {c.themeLabel[theme]}
        </li>
      ))}
    </ul>
  );
}

function ChapterMedia({ event }: { event: Activity }) {
  const photos = event.images ?? [];
  if (!event.video && !event.quote && photos.length === 0) return null;
  return (
    <div className="activity-chapter-media">
      {photos.length > 0 ? (
        <div className="activity-chapter-photos">
          {photos.map((photo) => (
            <figure
              key={photo.src}
              className={`activity-chapter-figure${photo.frame === "portrait" ? " is-portrait" : ""}`}
            >
              <img
                className="activity-chapter-image"
                src={photo.src}
                alt={photo.alt}
                loading="lazy"
                decoding="async"
              />
              {photo.caption ? <figcaption className="activity-chapter-caption">{photo.caption}</figcaption> : null}
            </figure>
          ))}
        </div>
      ) : null}
      {event.video ? (
        <div className="activity-chapter-video">
          <video controls playsInline preload="metadata" title={event.video.title}>
            <source src={event.video.src} />
          </video>
          <p className="activity-chapter-video-label">
            <Clapperboard aria-hidden="true" className="size-3.5" />
            {event.video.title}
          </p>
        </div>
      ) : null}
      {event.quote ? (
        <blockquote className="activity-chapter-quote">
          <p>{event.quote.text}</p>
          {event.quote.attribution ? <cite>{event.quote.attribution}</cite> : null}
        </blockquote>
      ) : null}
    </div>
  );
}

function Docs({
  event,
  c,
  announce,
  className = "activity-chapter-docs",
}: {
  event: Activity;
  c: Copy;
  announce: (message: string) => void;
  className?: string;
}) {
  if (event.documents.length === 0) return null;
  return (
    <div className={className}>
      {event.documents.map((doc) => (
        <DownloadButton
          key={doc.href}
          href={doc.href}
          label={doc.label}
          busyLabel={c.downloading}
          doneLabel={c.downloaded}
          srTitle={`${event.title} — ${doc.label}`}
          onDownload={() =>
            trackEvent("timeline-file-download", {
              event: event.id,
              file: doc.href,
            })
          }
          onDone={() => announce(`${c.downloaded}: ${doc.label}`)}
        />
      ))}
    </div>
  );
}

function HubPin({
  hub,
  c,
  lang,
}: {
  hub: HubId;
  c: Copy;
  lang: Lang;
}) {
  return (
    <Link
      to={lang === "ar" ? "/ar/regions" : "/regions"}
      search={{ hub }}
      className="activity-hub-pin"
    >
      <MapPin aria-hidden="true" className="size-3.5" />
      {c.timelineHubPin}: {hubTitle(c, hub)}
    </Link>
  );
}

export function ActivityTimeline({ c, lang, announce }: Props) {
  // Newest first: the source is oldest-first with undated (TBC) items last, so reversing puts upcoming items on top.
  const allItems = useMemo(() => documentedActivities(c).reverse(), [c]);
  const reduced = usePrefersReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const navLockRef = useRef<{ index: number; until: number } | null>(null);
  const [active, setActive] = useState(0);
  const [chapterProgress, setChapterProgress] = useState(0);
  // List view is the default everywhere; the cinematic journey is opt-in and remembered.
  const [view, setView] = useState<ViewMode>("compact");
  const [regionFilter, setRegionFilter] = useState<"all" | HubId>("all");
  const [yearFilter, setYearFilter] = useState<"all" | string>("all");
  const [formatFilter, setFormatFilter] = useState<"all" | ActivityFormat>("all");
  const [themeFilter, setThemeFilter] = useState<"all" | ActivityTheme>("all");
  const [query, setQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    if (!filtersOpen) return;
    function onEsc(event: KeyboardEvent) {
      if (event.key === "Escape") setFiltersOpen(false);
    }
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [filtersOpen]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY);
      if (saved === "compact" || saved === "cinematic") setView(saved);
    } catch {
      /* private mode */
    }
  }, []);

  const years = useMemo(
    () =>
      Array.from(new Set(allItems.map((item) => activityYear(item.dateISO))))
        .filter((year) => year !== "TBC")
        .sort()
        .reverse(),
    [allItems],
  );

  const regions = useMemo(() => {
    const ids = new Set<HubId>();
    for (const item of allItems) {
      for (const hub of activityHubIds(item)) ids.add(hub);
    }
    return c.hubs.filter((hub) => ids.has(hub.id));
  }, [allItems, c.hubs]);

  const formats = useMemo(
    () => (Object.keys(c.formatLabel) as ActivityFormat[]).filter((f) => allItems.some((i) => i.format === f)),
    [allItems, c.formatLabel],
  );

  const themes = useMemo(
    () => (Object.keys(c.themeLabel) as ActivityTheme[]).filter((t) => allItems.some((i) => i.themes.includes(t))),
    [allItems, c.themeLabel],
  );

  const needle = query.trim().toLowerCase();
  const filtersActive =
    regionFilter !== "all" || yearFilter !== "all" || formatFilter !== "all" || themeFilter !== "all" || needle !== "";

  const items = useMemo(() => {
    return allItems.filter((item) => {
      if (yearFilter !== "all" && activityYear(item.dateISO) !== yearFilter) return false;
      if (regionFilter !== "all" && !activityHubIds(item).includes(regionFilter)) return false;
      if (formatFilter !== "all" && item.format !== formatFilter) return false;
      if (themeFilter !== "all" && !item.themes.includes(themeFilter)) return false;
      if (needle) {
        const haystack = `${item.title} ${item.where} ${item.summary}`.toLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });
  }, [allItems, regionFilter, yearFilter, formatFilter, themeFilter, needle]);

  const total = items.length;
  const activeSafe = Math.min(active, Math.max(0, total - 1));
  const activeItem = items[activeSafe];

  useEffect(() => {
    setActive(0);
  }, [regionFilter, yearFilter, formatFilter, themeFilter, needle, view]);

  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash) return;
    const index = items.findIndex((item) => item.id === hash);
    if (index < 0) return;
    setActive(index);
    requestAnimationFrame(() => {
      document.getElementById(hash)?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    });
  }, [items, reduced]);

  useEffect(() => {
    if (view !== "cinematic") return;
    const root = rootRef.current;
    if (!root) return;
    const chapters = Array.from(root.querySelectorAll<HTMLElement>("[data-chapter]"));
    if (!chapters.length) return;

    let frame = 0;
    let lastBest = -1;
    let lastProgress = -1;

    function measure() {
      frame = 0;
      const lock = navLockRef.current;
      if (lock && performance.now() < lock.until) {
        if (lastBest !== lock.index) {
          lastBest = lock.index;
          setActive(lock.index);
        }
        return;
      }
      if (lock) navLockRef.current = null;

      const viewMid = window.innerHeight * 0.38;
      let best = 0;
      let bestDist = Infinity;
      for (let index = 0; index < chapters.length; index++) {
        const chapter = chapters[index]!;
        const rect = chapter.getBoundingClientRect();
        const mid = rect.top + rect.height * 0.35;
        const dist = Math.abs(mid - viewMid);
        if (dist < bestDist) {
          bestDist = dist;
          best = index;
        }
      }

      if (best !== lastBest) {
        lastBest = best;
        setActive(best);
      }

      const current = chapters[best];
      if (!current) return;
      const rect = current.getBoundingClientRect();
      const local = Math.min(1, Math.max(0, (viewMid - rect.top) / Math.max(1, rect.height)));
      if (Math.abs(local - lastProgress) >= 0.03) {
        lastProgress = local;
        setChapterProgress(local);
      }
    }

    function requestMeasure() {
      if (frame) return;
      frame = requestAnimationFrame(measure);
    }

    measure();
    window.addEventListener("scroll", requestMeasure, { passive: true });
    window.addEventListener("resize", requestMeasure);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", requestMeasure);
      window.removeEventListener("resize", requestMeasure);
    };
  }, [items, view]);

  useEffect(() => {
    const id = activeItem?.id;
    if (!id || typeof window === "undefined") return;
    const next = `#${id}`;
    if (window.location.hash === next) return;
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${next}`);
  }, [activeItem?.id]);

  function scrollToChapter(index: number) {
    const clamped = Math.min(items.length - 1, Math.max(0, index));
    const id = items[clamped]?.id;
    if (!id) return;

    // Keep scroll-spy from snapping active back while we animate to the target.
    navLockRef.current = { index: clamped, until: performance.now() + 900 };
    setActive(clamped);

    const node = document.getElementById(id);
    if (!node) return;

    const chrome = rootRef.current?.querySelector<HTMLElement>(".activity-journey-chrome");
    const offset = (chrome?.getBoundingClientRect().height ?? 96) + 24;
    const top = node.getBoundingClientRect().top + window.scrollY - offset;
    window.scrollTo({
      top: Math.max(0, top),
      behavior: reduced ? "auto" : "smooth",
    });
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      const root = rootRef.current;
      if (!root) return;
      const rect = root.getBoundingClientRect();
      const inView = rect.top < window.innerHeight * 0.85 && rect.bottom > window.innerHeight * 0.15;
      if (!inView) return;

      const rtl = lang === "ar";
      let delta = 0;
      if (event.key === "ArrowDown" || event.key === "PageDown") delta = 1;
      else if (event.key === "ArrowUp" || event.key === "PageUp") delta = -1;
      else if (event.key === "ArrowRight") delta = rtl ? -1 : 1;
      else if (event.key === "ArrowLeft") delta = rtl ? 1 : -1;
      else return;
      if (!items.length) return;
      event.preventDefault();
      scrollToChapter(activeSafe + delta);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeSafe, items, lang, reduced, view]);

  const journeyProgress =
    total <= 1 ? 1 : Math.min(1, (activeSafe + (reduced ? 1 : chapterProgress * 0.85)) / total);

  function setViewMode(mode: ViewMode) {
    setView(mode);
    try {
      localStorage.setItem(VIEW_KEY, mode);
    } catch {
      /* ignore */
    }
  }

  function renderYearBreak(year: string, key: string) {
    return (
      <div key={key} className="activity-year-break" aria-hidden="true">
        <span>{year}</span>
      </div>
    );
  }

  return (
    <div ref={rootRef} className={`activity-journey is-${view}`}>
      <div className="activity-journey-chrome">
        <div className="activity-journey-chrome-top">
          <p className="activity-journey-now" aria-live="polite">
            <span className="activity-journey-now-label">{c.showing}</span>
            <span className="activity-journey-now-title">{activeItem?.title ?? "—"}</span>
          </p>
          <div className="activity-journey-toolbar">
            <button type="button" className="activity-drawer-open" onClick={() => setFiltersOpen(true)}>
              <Search aria-hidden="true" className="size-3.5" />
              {c.timelineFilters}
              {filtersActive ? <span className="activity-filters-active-dot" aria-hidden="true" /> : null}
            </button>
            <div className="activity-view-toggle" role="group" aria-label={c.timelineViewMode}>
              <button
                type="button"
                className={view === "cinematic" ? "is-active" : ""}
                aria-pressed={view === "cinematic"}
                onClick={() => setViewMode("cinematic")}
              >
                <Clapperboard aria-hidden="true" className="size-3.5" />
                {c.timelineCinematic}
              </button>
              <button
                type="button"
                className={view === "compact" ? "is-active" : ""}
                aria-pressed={view === "compact"}
                onClick={() => setViewMode("compact")}
              >
                <LayoutList aria-hidden="true" className="size-3.5" />
                {c.timelineCompact}
              </button>
            </div>
            <p className="activity-journey-count" dir="ltr">
              <span className="tabular-nums">{String(total ? activeSafe + 1 : 0).padStart(2, "0")}</span>
              <span className="activity-journey-count-sep">/</span>
              <span className="tabular-nums">{String(total).padStart(2, "0")}</span>
            </p>
          </div>
        </div>

        {filtersOpen && typeof document !== "undefined"
          ? createPortal(
        <div className="activity-drawer-layer">
          <button
            type="button"
            className="activity-drawer-backdrop"
            aria-label={c.timelineClose}
            tabIndex={-1}
            onClick={() => setFiltersOpen(false)}
          />
          <aside className="activity-drawer" aria-label={c.timelineFilters}>
            <div className="activity-drawer-head">
              <h2 className="activity-drawer-title">{c.timelineFilters}</h2>
              <button type="button" className="activity-drawer-close" onClick={() => setFiltersOpen(false)}>
                {c.timelineClose}
              </button>
            </div>
          <div className="activity-filter-group">
            <label className="activity-filter-label" htmlFor="activity-search">
              {c.timelineSearch}
            </label>
            <input
              id="activity-search"
              autoFocus
              type="search"
              className="activity-search-input"
              value={query}
              placeholder={c.timelineSearchPlaceholder}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <div className="activity-filter-group" role="group" aria-label={c.timelineFilterFormat}>
            <span className="activity-filter-label">{c.timelineFilterFormat}</span>
            <div className="activity-filter-rail">
              <button
                type="button"
                className={`activity-filter-chip${formatFilter === "all" ? " is-active" : ""}`}
                onClick={() => setFormatFilter("all")}
              >
                {c.timelineFilterAll}
              </button>
              {formats.map((format) => (
                <button
                  key={format}
                  type="button"
                  className={`activity-filter-chip${formatFilter === format ? " is-active" : ""}`}
                  onClick={() => setFormatFilter(format)}
                >
                  {c.formatLabel[format]}
                </button>
              ))}
            </div>
          </div>
          <div className="activity-filter-group" role="group" aria-label={c.timelineFilterTheme}>
            <span className="activity-filter-label">{c.timelineFilterTheme}</span>
            <div className="activity-filter-rail">
              <button
                type="button"
                className={`activity-filter-chip${themeFilter === "all" ? " is-active" : ""}`}
                onClick={() => setThemeFilter("all")}
              >
                {c.timelineFilterAll}
              </button>
              {themes.map((theme) => (
                <button
                  key={theme}
                  type="button"
                  className={`activity-filter-chip${themeFilter === theme ? " is-active" : ""}`}
                  onClick={() => setThemeFilter(theme)}
                >
                  {c.themeLabel[theme]}
                </button>
              ))}
            </div>
          </div>
          <div className="activity-filter-group" role="group" aria-label={c.timelineFilterYear}>
            <span className="activity-filter-label">{c.timelineFilterYear}</span>
            <div className="activity-filter-rail">
              <button
                type="button"
                className={`activity-filter-chip${yearFilter === "all" ? " is-active" : ""}`}
                onClick={() => setYearFilter("all")}
              >
                {c.timelineFilterAll}
              </button>
              {years.map((year) => (
                <button
                  key={year}
                  type="button"
                  className={`activity-filter-chip${yearFilter === year ? " is-active" : ""}`}
                  onClick={() => setYearFilter(year)}
                >
                  {year}
                </button>
              ))}
            </div>
          </div>
          <div className="activity-filter-group" role="group" aria-label={c.timelineFilterRegion}>
            <span className="activity-filter-label">{c.timelineFilterRegion}</span>
            <div className="activity-filter-rail">
              <button
                type="button"
                className={`activity-filter-chip${regionFilter === "all" ? " is-active" : ""}`}
                onClick={() => setRegionFilter("all")}
              >
                {c.timelineFilterAll}
              </button>
              {regions.map((hub) => (
                <button
                  key={hub.id}
                  type="button"
                  className={`activity-filter-chip${regionFilter === hub.id ? " is-active" : ""}`}
                  onClick={() => setRegionFilter(hub.id)}
                >
                  {hub.title}
                </button>
              ))}
            </div>
          </div>
          </aside>
        </div>,
              document.body,
            )
          : null}

        {view === "cinematic" ? (
          <>
            <div className="activity-journey-progress-track" aria-hidden="true">
              <div
                className="activity-journey-progress-fill"
                style={{ transform: `scaleX(${reduced || !total ? 1 : journeyProgress})` }}
              />
            </div>
            <ol className="activity-journey-dots">
              {items.map((event, index) => {
                const parts = dateParts(event.dateISO, lang);
                const dateLabel = parts.tbc
                  ? parts.day
                  : `${parts.day} ${parts.month}`.trim();
                return (
                  <li key={event.id}>
                    <button
                      type="button"
                      className={`activity-journey-dot${index === activeSafe ? " is-active" : ""}${index < activeSafe ? " is-past" : ""}`}
                      aria-current={index === activeSafe ? "true" : undefined}
                      aria-label={`${dateLabel}: ${event.title}`}
                      onClick={() => scrollToChapter(index)}
                    >
                      <span className="activity-journey-dot-mark" aria-hidden="true" />
                      <span className="activity-journey-dot-label" dir="ltr">
                        {dateLabel}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </>
        ) : null}

        <div className="activity-journey-nav">
          <button
            type="button"
            className="activity-nav-btn"
            disabled={activeSafe <= 0 || !total}
            onClick={() => scrollToChapter(activeSafe - 1)}
          >
            <ChevronLeft aria-hidden="true" className="size-4 rtl-flip" />
            {c.timelinePrev}
          </button>
          <button
            type="button"
            className="activity-nav-btn"
            disabled={activeSafe >= total - 1 || !total}
            onClick={() => scrollToChapter(activeSafe + 1)}
          >
            {c.timelineNext}
            <ChevronRight aria-hidden="true" className="size-4 rtl-flip" />
          </button>
        </div>
      </div>

      {!total ? (
        <p className="activity-empty">{c.timelineEmptyFilter}</p>
      ) : view === "compact" ? (
        <ol className="activity-compact-list">
          {items.map((event, index) => {
            const parts = dateParts(event.dateISO, lang);
            const hub = event.hubId;
            const cover = event.images?.[0];
            const compactDate = parts.tbc
              ? parts.day
              : `${parts.day} ${parts.month} ${parts.year}`.trim();
            return (
              <li key={event.id}>
                <article
                  id={event.id}
                  data-chapter
                  className={`activity-compact-card${index === activeSafe ? " is-active" : ""}`}
                >
                  <div className="activity-compact-cover">
                    {cover ? (
                      <img src={cover.src} alt={cover.alt} loading="lazy" decoding="async" />
                    ) : (
                      <span className="activity-compact-cover-placeholder" dir="ltr" aria-hidden="true">
                        {compactDate}
                      </span>
                    )}
                  </div>
                  <div className="activity-compact-body">
                    <span className="activity-compact-date" dir="ltr">
                      {compactDate}
                    </span>
                    <h3 className="activity-compact-title">{event.title}</h3>
                    <Tags event={event} c={c} />
                    <p className="activity-chapter-where">{event.where}</p>
                    <details className="activity-compact-more">
                      <summary>{c.timelineReadMore}</summary>
                      <p className="activity-chapter-summary">{event.summary}</p>
                      <ChapterMedia event={event} />
                      {hub ? <HubPin hub={hub} c={c} lang={lang} /> : null}
                      <Docs event={event} c={c} announce={announce} />
                    </details>
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
      ) : (
        <div className="activity-journey-chapters">
          {items.map((event, index) => {
            const parts = dateParts(event.dateISO, lang);
            const step = String(index + 1).padStart(2, "0");
            const isActive = index === activeSafe || reduced;
            const docCount = event.documents.length;
            const year = activityYear(event.dateISO);
            const prevYear = index > 0 ? activityYear(items[index - 1]!.dateISO) : null;
            const hub = event.hubId;

            return (
              <div key={event.id}>
                {year !== prevYear && year !== "TBC" ? renderYearBreak(year, `cine-y-${year}`) : null}
                <section
                  id={event.id}
                  data-chapter
                  className={`activity-chapter${isActive ? " is-active" : ""}`}
                  aria-labelledby={`activity-title-${event.id}`}
                >
                  <div className="activity-chapter-sticky">
                    <aside className="activity-chapter-date" aria-hidden="true">
                      <span className="activity-chapter-day tabular-nums" dir="ltr">
                        {parts.day}
                      </span>
                      {parts.tbc ? null : (
                        <span className="activity-chapter-monthyear" dir="ltr">
                          {parts.month}
                          <span className="activity-chapter-year">{parts.year}</span>
                        </span>
                      )}
                      <span className="activity-chapter-node" />
                    </aside>

                    <article className="activity-chapter-panel">
                      <Chunk index={0} className="activity-chapter-kicker-wrap">
                        <p className="activity-chapter-kicker">
                          <span className="activity-chapter-step tabular-nums" dir="ltr">
                            {step}
                            <span className="activity-chapter-step-total">
                              {" "}
                              / {String(total).padStart(2, "0")}
                            </span>
                          </span>
                          <span className="activity-chapter-when" dir="ltr">
                            {event.when}
                          </span>
                        </p>
                        {docCount > 0 ? (
                          <p className="activity-chapter-docs-count">
                            <FileText aria-hidden="true" className="size-3.5 shrink-0" />
                            <span>
                              {docCount}{" "}
                              {docCount === 1 ? c.timelineDocument : c.timelineDocuments}
                            </span>
                          </p>
                        ) : null}
                      </Chunk>

                      <Chunk index={1}>
                        <Tags event={event} c={c} />
                      </Chunk>

                      <Chunk index={2}>
                        {reduced || !isActive ? (
                          <h3 id={`activity-title-${event.id}`} className="activity-chapter-title">
                            {event.title}
                          </h3>
                        ) : (
                          <SplitWords
                            as="h3"
                            id={`activity-title-${event.id}`}
                            text={event.title}
                            className="activity-chapter-title is-revealed"
                          />
                        )}
                      </Chunk>

                      <Chunk index={3}>
                        <p className="activity-chapter-where">{event.where}</p>
                      </Chunk>

                      <Chunk index={4}>
                        <p className="activity-chapter-summary">{event.summary}</p>
                      </Chunk>

                      <Chunk index={5}>
                        <ChapterMedia event={event} />
                      </Chunk>

                      {hub ? (
                        <Chunk index={6}>
                          <HubPin hub={hub} c={c} lang={lang} />
                        </Chunk>
                      ) : null}

                      <Chunk index={7}>
                        <Docs event={event} c={c} announce={announce} />
                      </Chunk>
                    </article>
                  </div>
                </section>
              </div>
            );
          })}
        </div>
      )}

      <p className="activity-timeline-closing">{c.timelineClosing}</p>

      <button
        type="button"
        className="activity-float-filter"
        onClick={() => {
          setFiltersOpen(true);
          trackEvent("activity-float-filter", {});
        }}
      >
        <Search aria-hidden="true" className="size-4" />
        {c.timelineJumpFilters}
      </button>
    </div>
  );
}
