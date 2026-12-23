"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import {
  BadgeCheck,
  ExternalLink,
  Film,
  MessagesSquare,
  MessageSquare,
  Flag,
  CheckCircle2,
  XCircle,
  PencilLine,
  EyeOff,
  Eye,
  RefreshCw,
  Loader2,
  Inbox,
  MapPin,
  Route,
  X,
  AlertCircle,
  ShieldAlert,
  Search,
  Image as ImageIcon,
} from "lucide-react";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { PageHeader } from "@/components/dashboard/DashboardUI";
import { communityModerationService as api } from "@/features/community/services/communityModerationService";
import { useQueueRefresh } from "@/context/NotificationContext";
import { formatDateTimeVN } from "@/lib/money";
import { optimizeImageUrl } from "@/lib/imageUrl";
import { LimitedField } from "@/components/ui/LimitedField";

/**
 * Trang Duyệt Bài Viết Cộng Đồng của Kiểm duyệt viên.
 * Đường dẫn: /moderator/community
 *
 * Hai việc chính:
 *  - Bài chờ duyệt: duyệt, yêu cầu chỉnh sửa hoặc từ chối kèm ghi chú gửi tác giả.
 *  - Báo cáo vi phạm: xác nhận (ẩn hoặc giữ bài) hoặc bác bỏ báo cáo, hiện lại bài đã ẩn.
 *  - Bình luận bị báo cáo: bình luận hiện ngay khi đăng; cộng đồng báo cáo, kiểm duyệt viên ẩn hoặc bác bỏ.
 * Chỉ bài đã được duyệt mới xuất hiện trên bảng tin của du khách. Bài mới chỉ gắn tour (không gắn điểm đến).
 */

const NOTE_MAX = 500;
const PAGE_SIZE = 10;

const REPORT_REASONS = {
  SPAM: "Spam hoặc quảng cáo",
  INAPPROPRIATE_CONTENT: "Nội dung không phù hợp",
  HATE_SPEECH: "Ngôn từ thù ghét",
  FALSE_INFORMATION: "Thông tin sai sự thật",
  COPYRIGHT_VIOLATION: "Vi phạm bản quyền",
  OTHER: "Lý do khác",
};

const POST_STATUS = {
  PUBLISHED: { label: "Đang hiển thị", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  PENDING_REVIEW: { label: "Chờ duyệt", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  REJECTED: { label: "Đã từ chối", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  NEEDS_REVISION: { label: "Cần chỉnh sửa", cls: "bg-sky-50 text-sky-700 border-sky-200" },
  DRAFT: { label: "Bản nháp", cls: "bg-slate-100 text-slate-600 border-slate-200" },
};

const POST_STATUS_TABS = [
  { id: "PENDING_REVIEW", label: "Chờ duyệt" },
  { id: "PUBLISHED", label: "Đã duyệt" },
  { id: "NEEDS_REVISION", label: "Cần chỉnh sửa" },
  { id: "REJECTED", label: "Đã từ chối" },
];

const REPORT_STATUS_TABS = [
  { id: "PENDING", label: "Chờ xử lý" },
  { id: "RESOLVED", label: "Đã xác nhận" },
  { id: "DISMISSED", label: "Đã bác bỏ" },
];

const TONES = {
  success: {
    button: "bg-emerald-600 hover:bg-emerald-700",
    iconWrap: "bg-emerald-50 text-emerald-600 border-emerald-100",
    Icon: CheckCircle2,
  },
  warning: {
    button: "bg-amber-500 hover:bg-amber-600",
    iconWrap: "bg-amber-50 text-amber-600 border-amber-100",
    Icon: PencilLine,
  },
  danger: {
    button: "bg-rose-600 hover:bg-rose-700",
    iconWrap: "bg-rose-50 text-rose-600 border-rose-100",
    Icon: XCircle,
  },
  neutral: {
    button: "bg-slate-800 hover:bg-slate-900",
    iconWrap: "bg-slate-100 text-slate-600 border-slate-200",
    Icon: ShieldAlert,
  },
};

function formatTime(value) {
  if (!value) return "";
  return formatDateTimeVN(value);
}

function initialOf(name) {
  return (name || "?").trim().charAt(0).toUpperCase() || "?";
}

/* ── Hộp thoại nhập ghi chú trước khi quyết định ─────────────────────────── */
function NoteDialog({ config, busy, onClose, onConfirm }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  if (!config) return null;
  const tone = TONES[config.tone] || TONES.neutral;
  const ToneIcon = tone.Icon;

  const submit = () => {
    if (config.required && !note.trim()) {
      setError("Vui lòng nhập ghi chú để tác giả hiểu lý do.");
      return;
    }
    onConfirm(note);
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={config.title}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-100 overflow-hidden"
      >
        <div className="px-6 pt-6 pb-4 flex items-start gap-3">
          <div
            className={`w-11 h-11 rounded-2xl border flex items-center justify-center shrink-0 ${tone.iconWrap}`}
          >
            <ToneIcon size={20} />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900 tracking-tight">{config.title}</h3>
            {config.subject && (
              <p className="text-xs font-medium text-slate-700 mt-1 truncate">{config.subject}</p>
            )}
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">{config.description}</p>
          </div>
        </div>

        <div className="px-6 pb-4 space-y-1.5">
          <label className="text-xs font-medium text-slate-700 block">
            {config.noteLabel || "Ghi chú"}
            {config.required && <span className="text-rose-500"> *</span>}
          </label>
          <div className="relative">
            <LimitedField
              as="textarea"
              counter="always"
              limit={NOTE_MAX}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                if (error) setError("");
              }}
              rows={4}
              disabled={busy}
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/25 focus:border-teal-500 resize-none leading-relaxed transition-colors"
            />
          </div>
          {error && (
            <p className="text-[11px] font-medium text-rose-600 flex items-center gap-1.5">
              <AlertCircle size={13} />
              {error}
            </p>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/60 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 font-medium text-xs border border-slate-200 transition-colors cursor-pointer disabled:opacity-50"
          >
            Hủy bỏ
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={busy}
            className={`px-5 py-2.5 rounded-xl text-white font-medium text-xs transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5 ${tone.button}`}
          >
            {busy && <Loader2 size={14} className="animate-spin" />}
            <span>{busy ? "Đang xử lý..." : config.confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── Các khối dùng chung ────────────────────────────────────────────────── */
function Avatar({ name, url }) {
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={optimizeImageUrl(url, 96)} alt={name || "Tác giả"} loading="lazy" decoding="async" className="w-10 h-10 rounded-full object-cover shrink-0" />;
  }
  return (
    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-teal-500 to-sky-600 text-white text-sm font-semibold flex items-center justify-center shrink-0">
      {initialOf(name)}
    </div>
  );
}

/**
 * Đoạn chữ thu gọn tối đa `lines` dòng, có "Xem thêm" / "Thu gọn" như Facebook.
 * Nút chỉ hiện khi chữ thực sự dài hơn số dòng cho phép (đo bằng ResizeObserver).
 * `[overflow-wrap:anywhere]` để chuỗi dài không có khoảng trắng (đường dẫn, mã) vẫn xuống dòng.
 */
const CLAMP = { 2: "line-clamp-2", 3: "line-clamp-3", 4: "line-clamp-4", 5: "line-clamp-5" };

function ExpandableText({ as: Tag = "p", lines = 4, className = "", children }) {
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const observerRef = useRef(null);

  // Callback ref: gắn ResizeObserver khi phần tử xuất hiện, đo lại khi đổi kích thước
  const measureRef = useCallback((el) => {
    observerRef.current?.disconnect();
    if (!el) return;
    const check = () => {
      if (!el.classList.contains("line-clamp-none")) {
        setOverflowing(el.scrollHeight - el.clientHeight > 1);
      }
    };
    const ro = new ResizeObserver(check);
    ro.observe(el);
    observerRef.current = ro;
  }, []);

  return (
    <div>
      <Tag
        ref={measureRef}
        className={`whitespace-pre-line [overflow-wrap:anywhere] ${expanded ? "line-clamp-none" : CLAMP[lines]} ${className}`}
      >
        {children}
      </Tag>
      {(overflowing || expanded) && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-1 text-[13px] font-medium text-slate-500 hover:text-slate-800 hover:underline cursor-pointer"
        >
          {expanded ? "Thu gọn" : "Xem thêm"}
        </button>
      )}
    </div>
  );
}

/**
 * Tour gắn trong bài: bấm để mở bản xem tour (tab mới) và đối chiếu nội dung bài.
 * Kèm nhãn người viết đã tham gia tour (đặt vé đã thanh toán hoặc đã đi) hay chưa.
 * Bài cũ có thể còn gắn điểm đến: vẫn hiển thị dạng chữ.
 */
function PlaceLine({ destinationName, tourId, tourTitle, authorJoinedTour }) {
  if (!destinationName && !tourId) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tourId && (
        <Link
          href={`/moderator/tours/${tourId}`}
          target="_blank"
          className="inline-flex items-center gap-1 max-w-full text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-full px-2.5 py-0.5 transition-colors"
          title="Mở tour trong tab mới"
        >
          <Route size={11} />
          <span className="truncate">{tourTitle || `Tour #${tourId}`}</span>
          <ExternalLink size={10} className="shrink-0 text-slate-400" />
        </Link>
      )}
      {tourId && authorJoinedTour === true && (
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-full px-2.5 py-0.5">
          <BadgeCheck size={11} />
          Đã tham gia tour
        </span>
      )}
      {tourId && authorJoinedTour === false && (
        <span
          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 rounded-full px-2.5 py-0.5"
          title="Người viết chưa đặt vé hoặc chưa đi tour này: có thể là câu hỏi trước chuyến đi, hoặc đánh giá chưa xác thực"
        >
          Chưa tham gia tour
        </span>
      )}
      {destinationName && (
        <span className="inline-flex items-center gap-1 max-w-full text-[11px] font-medium text-slate-600 bg-slate-100 rounded-full px-2.5 py-0.5">
          <MapPin size={11} />
          <span className="truncate" title={destinationName}>{destinationName}</span>
        </span>
      )}
    </div>
  );
}

/** Ảnh (lưới, bấm mở ảnh gốc) và video (phát ngay) đính kèm bài: kiểm duyệt viên phải xem hết trước khi duyệt. */
function PostMedia({ mediaList }) {
  const media = (mediaList || []).filter((m) => m?.mediaUrl);
  const images = media.filter((m) => m.mediaType !== "VIDEO");
  const videos = media.filter((m) => m.mediaType === "VIDEO");
  if (media.length === 0) return null;
  return (
    <div className="space-y-2">
      {videos.length > 0 && (
        <div className="grid sm:grid-cols-2 gap-2">
          {videos.map((m) => (
            <video
              key={m.id ?? m.mediaUrl}
              src={m.mediaUrl}
              controls
              preload="metadata"
              className="w-full aspect-video rounded-xl bg-slate-900 border border-slate-200"
            >
              <a href={m.mediaUrl} target="_blank" rel="noreferrer">Mở video</a>
            </video>
          ))}
        </div>
      )}
      {images.length > 0 && (
        <div className={`grid gap-2 ${images.length === 1 ? "grid-cols-1 max-w-sm" : images.length === 2 ? "grid-cols-2 max-w-lg" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"}`}>
          {images.map((m) => (
            <a
              key={m.id ?? m.mediaUrl}
              href={m.mediaUrl}
              target="_blank"
              rel="noreferrer"
              className={`group relative block overflow-hidden rounded-xl border border-slate-200 bg-slate-100 ${images.length === 1 ? "aspect-[16/10]" : "aspect-[4/3]"}`}
              title="Mở ảnh gốc"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={optimizeImageUrl(m.mediaUrl, 480)} alt="Ảnh đính kèm bài viết" loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.03]" />
            </a>
          ))}
        </div>
      )}
      {videos.length > 0 && (
        <p className="text-[11px] text-slate-500 inline-flex items-center gap-1">
          <Film size={11} />
          {videos.length} video đính kèm, hãy xem hết trước khi duyệt.
        </p>
      )}
    </div>
  );
}

function EmptyState({ icon: Icon, title, text }) {
  return (
    <div className="py-16 flex flex-col items-center text-center">
      <div className="w-14 h-14 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
        <Icon size={26} />
      </div>
      <p className="text-sm font-semibold text-slate-800 mt-4">{title}</p>
      {text && <p className="text-xs text-slate-500 mt-1 max-w-sm leading-relaxed">{text}</p>}
    </div>
  );
}


function Skeleton() {
  return (
    <div className="space-y-4">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-44 rounded-xl bg-slate-100 animate-pulse" />
      ))}
    </div>
  );
}

function ActionButton({ tone, icon: Icon, children, onClick, disabled, fullWidth = false }) {
  const styles = {
    success: "bg-emerald-600 hover:bg-emerald-700 text-white border-transparent shadow-xs",
    warning: "bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200",
    danger: "bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200",
    neutral: "bg-white hover:bg-slate-100 text-slate-700 border-slate-200",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${fullWidth ? "w-full" : ""} ${styles[tone]}`}
    >
      <Icon size={14} className="shrink-0" />
      <span>{children}</span>
    </button>
  );
}

/* ── Trang chính ────────────────────────────────────────────────────────── */
export default function ModeratorCommunityPage() {
  const { confirm, confirmDialog } = useConfirm();

  const [activeTab, setActiveTab] = useState("posts"); // "posts" | "reports" | "comments"
  const [searchQuery, setSearchQuery] = useState("");
  const [toast, setToast] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);

  const [postStatus, setPostStatus] = useState("PENDING_REVIEW");
  const [posts, setPosts] = useState({ items: [], total: 0, hasMore: false, page: 0 });
  const [postsState, setPostsState] = useState({ loading: true, more: false, error: "" });
  const [pendingPostTotal, setPendingPostTotal] = useState(0);

  const [reportStatus, setReportStatus] = useState("PENDING");
  const [reports, setReports] = useState({ items: [], total: 0, hasMore: false, page: 0 });
  const [reportsState, setReportsState] = useState({ loading: true, more: false, error: "" });
  const [pendingReportTotal, setPendingReportTotal] = useState(0);

  const [commentStatus, setCommentStatus] = useState("PENDING");
  const [commentReports, setCommentReports] = useState({ items: [], total: 0, hasMore: false, page: 0 });
  const [commentState, setCommentState] = useState({ loading: true, more: false, error: "" });
  const [pendingCommentTotal, setPendingCommentTotal] = useState(0);

  const showToast = useCallback((message, type = "success") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3800);
  }, []);

  /* Tải danh sách; page 0 thay thế, page lớn hơn thì nối thêm */
  const loadPosts = useCallback(async (status = "PENDING_REVIEW", page = 0, silent = false) => {
    if (!silent) setPostsState((s) => ({ ...s, loading: page === 0, more: page > 0, error: "" }));
    try {
      const result = await api.getModerationPosts({ status, page, size: PAGE_SIZE });
      setPosts((prev) => ({
        items: page === 0 ? result.items : [...prev.items, ...result.items],
        total: result.total,
        hasMore: result.hasMore,
        page,
      }));
      if (status === "PENDING_REVIEW") setPendingPostTotal(result.total);
      setPostsState({ loading: false, more: false, error: "" });
    } catch (err) {
      setPostsState({
        loading: false,
        more: false,
        error: err?.message || "Không thể tải danh sách bài viết.",
      });
    }
  }, []);

  const refreshPendingPostTotal = useCallback(async () => {
    try {
      const res = await api.getModerationPosts({ status: "PENDING_REVIEW", page: 0, size: 1 });
      setPendingPostTotal(res.total);
    } catch {
      // giữ số cũ
    }
  }, []);

  const loadReports = useCallback(
    async (status, page = 0) => {
      setReportsState((s) => ({ ...s, loading: page === 0, more: page > 0, error: "" }));
      try {
        const result = await api.getReports({ status, page, size: PAGE_SIZE });
        setReports((prev) => ({
          items: page === 0 ? result.items : [...prev.items, ...result.items],
          total: result.total,
          hasMore: result.hasMore,
          page,
        }));
        if (status === "PENDING") setPendingReportTotal(result.total);
        setReportsState({ loading: false, more: false, error: "" });
      } catch (err) {
        setReportsState({
          loading: false,
          more: false,
          error: err?.message || "Không thể tải danh sách báo cáo.",
        });
      }
    },
    []
  );

  const loadCommentReports = useCallback(async (status, page = 0) => {
    setCommentState((s) => ({ ...s, loading: page === 0, more: page > 0, error: "" }));
    try {
      const result = await api.getCommentReports({ status, page, size: PAGE_SIZE });
      setCommentReports((prev) => ({
        items: page === 0 ? result.items : [...prev.items, ...result.items],
        total: result.total,
        hasMore: result.hasMore,
        page,
      }));
      if (status === "PENDING") setPendingCommentTotal(result.total);
      setCommentState({ loading: false, more: false, error: "" });
    } catch (err) {
      setCommentState({
        loading: false,
        more: false,
        error: err?.message || "Không thể tải danh sách báo cáo bình luận.",
      });
    }
  }, []);

  /* Số lượng ở tab báo cáo chờ xử lý, luôn lấy riêng để hiện trên nhãn tab */
  const refreshPendingReportTotal = useCallback(async () => {
    try {
      const [posts, comments] = await Promise.all([
        api.getReports({ status: "PENDING", page: 0, size: 1 }),
        api.getCommentReports({ status: "PENDING", page: 0, size: 1 }),
      ]);
      setPendingReportTotal(posts.total);
      setPendingCommentTotal(comments.total);
    } catch {
      // giữ số cũ
    }
  }, []);

  // Thời gian thực: bài mới chờ duyệt → tải ngầm danh sách; báo cáo mới (bài hoặc bình luận) → cập nhật số
  // trên tab (danh sách đang xem chỉ tải lại khi đang mở đúng tab ở mục chờ xử lý)
  useQueueRefresh(["post-review"], () => {
    if (postStatus === "PENDING_REVIEW") loadPosts("PENDING_REVIEW", 0, true);
    else refreshPendingPostTotal();
  });
  useQueueRefresh(["post-report"], () => {
    refreshPendingReportTotal();
    if (activeTab === "reports" && reportStatus === "PENDING") loadReports("PENDING", 0);
    if (activeTab === "comments" && commentStatus === "PENDING") loadCommentReports("PENDING", 0);
  });

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      loadPosts("PENDING_REVIEW", 0);
      loadReports("PENDING", 0);
      loadCommentReports("PENDING", 0);
    });
    return () => {
      cancelled = true;
    };
  }, [loadPosts, loadReports, loadCommentReports]);

  const refreshAll = () => {
    loadPosts(postStatus, 0);
    if (postStatus !== "PENDING_REVIEW") refreshPendingPostTotal();
    loadReports(reportStatus, 0);
    loadCommentReports(commentStatus, 0);
    if (reportStatus !== "PENDING" || commentStatus !== "PENDING") refreshPendingReportTotal();
  };

  const changePostStatus = (status) => {
    setPostStatus(status);
    loadPosts(status, 0);
  };

  const changeReportStatus = (status) => {
    if (activeTab === "comments") {
      setCommentStatus(status);
      loadCommentReports(status, 0);
      return;
    }
    setReportStatus(status);
    loadReports(status, 0);
  };

  /* ── Xử lý báo cáo bình luận ────────────────────────────────────────── */
  const openCommentDecision = (report, mode) => {
    const config = {
      hide: {
        tone: "danger",
        title: "Xác nhận vi phạm và ẩn bình luận",
        description:
          "Bình luận bị gỡ khỏi bài viết. Các báo cáo chờ xử lý khác của bình luận này cũng được đánh dấu đã xử lý.",
        confirmLabel: "Ẩn bình luận",
      },
      dismiss: {
        tone: "neutral",
        title: "Bác bỏ báo cáo",
        description:
          "Bình luận không vi phạm và được giữ nguyên. Nếu bình luận đang bị tự ẩn do nhiều báo cáo, nó sẽ hiện lại khi không còn báo cáo chờ.",
        confirmLabel: "Bác bỏ báo cáo",
      },
    }[mode];
    setDialog({
      ...config,
      noteLabel: "Ghi chú xử lý (không bắt buộc)",
      required: false,
      subject: report.commentContent ? `“${report.commentContent.slice(0, 80)}”` : `Bình luận #${report.commentId}`,
      kind: "comment",
      report,
      mode,
    });
  };

  const submitCommentDecision = async (note) => {
    const { report, mode } = dialog;
    setBusy(true);
    try {
      if (mode === "dismiss") await api.dismissCommentReport(report.id, note);
      else await api.resolveCommentReport(report.id, { hideComment: true, note });
      setDialog(null);
      showToast(mode === "dismiss" ? "Đã bác bỏ báo cáo bình luận." : "Đã ẩn bình luận vi phạm.");
      loadCommentReports(commentStatus, 0);
      if (commentStatus !== "PENDING") refreshPendingReportTotal();
    } catch (err) {
      showToast(err?.message || "Không thể xử lý báo cáo bình luận.", "error");
    } finally {
      setBusy(false);
    }
  };

  /* ── Duyệt bài ──────────────────────────────────────────────────────── */
  const openPostDecision = (post, action) => {
    const config = {
      APPROVE: {
        tone: "success",
        title: "Duyệt bài viết",
        description: "Bài viết sẽ hiển thị trên bảng tin cho mọi du khách.",
        confirmLabel: "Duyệt bài",
        noteLabel: "Ghi chú (không bắt buộc)",
        required: false,
      },
      REQUEST_REVISION: {
        tone: "warning",
        title: "Yêu cầu chỉnh sửa",
        description: "Bài viết được trả về cho tác giả kèm ghi chú. Tác giả sửa xong có thể gửi duyệt lại.",
        confirmLabel: "Gửi yêu cầu",
        noteLabel: "Nội dung cần chỉnh sửa",
        required: true,
      },
      REJECT: {
        tone: "danger",
        title: "Từ chối bài viết",
        description: "Bài viết sẽ không được đăng. Ghi chú sẽ được gửi tới tác giả.",
        confirmLabel: "Từ chối bài",
        noteLabel: "Lý do từ chối",
        required: true,
      },
    }[action];
    setDialog({ ...config, subject: post.title, kind: "post", post, action });
  };

  const submitPostDecision = async (note) => {
    const { post, action } = dialog;
    setBusy(true);
    try {
      await api.moderatePost(post.id, { action, note });
      setPosts((prev) => ({
        ...prev,
        items: prev.items.filter((p) => p.id !== post.id),
        total: Math.max(0, prev.total - 1),
      }));
      if (postStatus === "PENDING_REVIEW") {
        setPendingPostTotal((n) => Math.max(0, n - 1));
      }
      setDialog(null);
      showToast(
        action === "APPROVE"
          ? `Đã duyệt bài "${post.title}".`
          : action === "REJECT"
          ? `Đã từ chối bài "${post.title}".`
          : `Đã yêu cầu tác giả chỉnh sửa bài "${post.title}".`
      );
    } catch (err) {
      showToast(err?.message || "Không thể xử lý bài viết.", "error");
    } finally {
      setBusy(false);
    }
  };

  /* ── Xử lý báo cáo ──────────────────────────────────────────────────── */
  const openReportDecision = (report, mode) => {
    const config = {
      hide: {
        tone: "danger",
        title: "Xác nhận vi phạm và ẩn bài",
        description:
          "Bài viết sẽ bị gỡ khỏi bảng tin. Các báo cáo chờ xử lý khác của bài này cũng được đánh dấu đã xử lý.",
        confirmLabel: "Ẩn bài viết",
      },
      keep: {
        tone: "warning",
        title: "Xác nhận báo cáo, giữ bài",
        description: "Ghi nhận báo cáo là đúng nhưng bài viết vẫn hiển thị.",
        confirmLabel: "Xác nhận báo cáo",
      },
      dismiss: {
        tone: "neutral",
        title: "Bác bỏ báo cáo",
        description: "Báo cáo sai hoặc bài không vi phạm. Bài viết được giữ nguyên.",
        confirmLabel: "Bác bỏ báo cáo",
      },
    }[mode];
    setDialog({
      ...config,
      noteLabel: "Ghi chú xử lý (không bắt buộc)",
      required: false,
      subject: report.postTitle || `Bài viết #${report.postId}`,
      kind: "report",
      report,
      mode,
    });
  };

  const submitReportDecision = async (note) => {
    const { report, mode } = dialog;
    setBusy(true);
    try {
      if (mode === "dismiss") await api.dismissReport(report.id, note);
      else await api.resolveReport(report.id, { hidePost: mode === "hide", note });
      setDialog(null);
      showToast(
        mode === "dismiss"
          ? "Đã bác bỏ báo cáo."
          : mode === "hide"
          ? "Đã ẩn bài viết vi phạm."
          : "Đã xác nhận báo cáo."
      );
      loadReports(reportStatus, 0);
      if (reportStatus !== "PENDING") refreshPendingReportTotal();
    } catch (err) {
      showToast(err?.message || "Không thể xử lý báo cáo.", "error");
    } finally {
      setBusy(false);
    }
  };

  const unhidePost = async (report) => {
    if (busy) return;
    const ok = await confirm({
      tone: "success",
      icon: "check",
      title: "Hiện lại bài viết?",
      subject: report.postTitle || `Bài viết #${report.postId}`,
      description: "Bài viết sẽ xuất hiện trở lại trên bảng tin nếu đã được duyệt.",
      confirmLabel: "Hiện lại bài",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api.setPostHidden(report.postId, false);
      setReports((prev) => ({
        ...prev,
        items: prev.items.map((r) => (r.postId === report.postId ? { ...r, postHidden: false } : r)),
      }));
      showToast("Đã hiện lại bài viết.");
    } catch (err) {
      showToast(err?.message || "Không thể hiện lại bài viết.", "error");
    } finally {
      setBusy(false);
    }
  };

  const togglePostVisibility = async (post, nextHidden) => {
    if (busy) return;
    const ok = await confirm({
      tone: nextHidden ? "danger" : "success",
      icon: nextHidden ? "warning" : "check",
      title: nextHidden ? "Ẩn bài viết khỏi cộng đồng?" : "Hiện lại bài viết?",
      subject: post.title || `Bài viết #${post.id}`,
      description: nextHidden
        ? "Bài viết sẽ bị tạm ẩn khỏi bảng tin cộng đồng cho tới khi bạn bật hiện lại."
        : "Bài viết sẽ hiển thị trở lại trên bảng tin cộng đồng.",
      confirmLabel: nextHidden ? "Ẩn bài viết" : "Hiện lại bài",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api.setPostHidden(post.id, nextHidden);
      setPosts((prev) => ({
        ...prev,
        items: prev.items.map((p) => (p.id === post.id ? { ...p, hidden: nextHidden } : p)),
      }));
      showToast(nextHidden ? "Đã ẩn bài viết." : "Đã hiện lại bài viết.");
    } catch (err) {
      showToast(err?.message || "Không thể cập nhật trạng thái hiển thị.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDialogConfirm = (note) => {
    if (!dialog) return;
    if (dialog.kind === "post") submitPostDecision(note);
    else if (dialog.kind === "comment") submitCommentDecision(note);
    else submitReportDecision(note);
  };

  /* ── Hiển thị — Bố cục 2 cột Moderation Workbench ─────────────────────── */
  const renderPostCard = (post) => {
    const mediaCount = (post.mediaList || []).filter((m) => m?.mediaUrl).length;
    const videoCount = (post.mediaList || []).filter((m) => m?.mediaUrl && m.mediaType === "VIDEO").length;
    const imageCount = mediaCount - videoCount;
    const st = POST_STATUS[post.status] || POST_STATUS.PENDING_REVIEW;
    const isPending = post.status === "PENDING_REVIEW";
    const isPublished = post.status === "PUBLISHED";

    return (
      <article
        key={post.id}
        className="grid grid-cols-1 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs transition hover:border-slate-300 lg:grid-cols-[minmax(0,1fr)_290px] xl:grid-cols-[minmax(0,1fr)_310px]"
      >
        {/* Cột trái: Nội dung bài viết & media */}
        <div className="min-w-0 space-y-3.5 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar name={post.authorName} url={post.authorAvatarUrl} />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-900">
                  {post.authorName || "Du khách"}
                </p>
                <p className="text-[11px] text-slate-500">Gửi lúc {formatTime(post.createdAt)}</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {post.hidden && (
                <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                  <EyeOff size={11} />
                  Đang ẩn
                </span>
              )}
              {post.reportCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700">
                  <Flag size={11} />
                  {post.reportCount} báo cáo
                </span>
              )}
            </div>
          </div>

          <PlaceLine
            destinationName={post.destinationName}
            tourId={post.tourId}
            tourTitle={post.tourTitle}
            authorJoinedTour={post.authorJoinedTour}
          />

          <div className="space-y-1.5">
            <ExpandableText as="h3" lines={2} className="text-base font-bold leading-snug text-slate-900">
              {post.title}
            </ExpandableText>
            <ExpandableText lines={4} className="text-sm leading-relaxed text-slate-700">
              {post.content}
            </ExpandableText>
          </div>

          <PostMedia mediaList={post.mediaList} />
        </div>

        {/* Cột phải: Bảng thẩm định nhanh & nút quyết định luôn trong tầm mắt */}
        <div className="flex flex-col justify-between gap-4 border-t border-slate-100 bg-slate-50/75 p-5 lg:border-l lg:border-t-0">
          <div className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Thông tin thẩm định
            </p>
            <dl className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">Trạng thái</dt>
                <dd className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${st.cls}`}>
                  {st.label}
                </dd>
              </div>
              {post.moderatedAt && !isPending && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-500">Duyệt lúc</dt>
                  <dd className="font-semibold text-slate-700">{formatTime(post.moderatedAt)}</dd>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500">Tệp đính kèm</dt>
                <dd className="inline-flex items-center gap-1 font-semibold text-slate-700">
                  <ImageIcon size={12} className="text-slate-400" />
                  {mediaCount === 0
                    ? "Không có"
                    : [
                        imageCount > 0 ? `${imageCount} ảnh` : null,
                        videoCount > 0 ? `${videoCount} video` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                </dd>
              </div>
              {post.tourId && (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-500">Xác thực tour</dt>
                  <dd
                    className={`font-semibold ${
                      post.authorJoinedTour ? "text-emerald-700" : "text-slate-600"
                    }`}
                  >
                    {post.authorJoinedTour ? "Đã tham gia" : "Chưa tham gia"}
                  </dd>
                </div>
              )}
            </dl>

            {post.moderationNote && !isPending && (
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                <span className="block text-[10.5px] font-bold uppercase tracking-wide text-slate-400">
                  Ghi chú kiểm duyệt
                </span>
                <p className="mt-0.5 leading-relaxed">{post.moderationNote}</p>
              </div>
            )}
          </div>

          <div className="space-y-2 border-t border-slate-200/70 pt-3">
            {isPending && (
              <>
                <ActionButton
                  tone="success"
                  icon={CheckCircle2}
                  fullWidth
                  onClick={() => openPostDecision(post, "APPROVE")}
                >
                  Duyệt đăng bài
                </ActionButton>
                <div className="grid grid-cols-2 gap-2">
                  <ActionButton
                    tone="warning"
                    icon={PencilLine}
                    fullWidth
                    onClick={() => openPostDecision(post, "REQUEST_REVISION")}
                  >
                    Yêu cầu sửa
                  </ActionButton>
                  <ActionButton
                    tone="danger"
                    icon={XCircle}
                    fullWidth
                    onClick={() => openPostDecision(post, "REJECT")}
                  >
                    Từ chối
                  </ActionButton>
                </div>
              </>
            )}

            {isPublished && (
              <>
                <Link
                  href={`/community/${post.id}`}
                  target="_blank"
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3.5 py-2.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                >
                  <ExternalLink size={13} />
                  Xem trên bảng tin
                </Link>
                {post.hidden ? (
                  <ActionButton
                    tone="success"
                    icon={Eye}
                    fullWidth
                    onClick={() => togglePostVisibility(post, false)}
                  >
                    Hiện lại bài viết
                  </ActionButton>
                ) : (
                  <ActionButton
                    tone="danger"
                    icon={EyeOff}
                    fullWidth
                    onClick={() => togglePostVisibility(post, true)}
                  >
                    Ẩn bài viết
                  </ActionButton>
                )}
              </>
            )}

            {!isPending && !isPublished && (
              <ActionButton
                tone="success"
                icon={CheckCircle2}
                fullWidth
                onClick={() => openPostDecision(post, "APPROVE")}
              >
                Duyệt lại bài này
              </ActionButton>
            )}
          </div>
        </div>
      </article>
    );
  };

  const renderReportCard = (report) => {
    const pending = report.status === "PENDING";
    const postStatus = POST_STATUS[report.postStatus];
    return (
      <article
        key={report.id}
        className="grid grid-cols-1 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs transition hover:border-slate-300 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]"
      >
        {/* Cột trái: Bài viết bị báo cáo */}
        <div className="min-w-0 space-y-3 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Bài bị báo cáo
            </span>
            {report.postHidden && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                <EyeOff size={11} />
                Đang ẩn
              </span>
            )}
            {postStatus && (
              <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${postStatus.cls}`}>
                {postStatus.label}
              </span>
            )}
          </div>

          <ExpandableText as="h3" lines={2} className="text-base font-bold leading-snug text-slate-900">
            {report.postTitle || `Bài viết #${report.postId}`}
          </ExpandableText>

          {report.postContentPreview && (
            <ExpandableText lines={4} className="text-sm leading-relaxed text-slate-600">
              {report.postContentPreview}
            </ExpandableText>
          )}

          {report.postAuthorName && (
            <p className="text-xs text-slate-500">
              Tác giả: <span className="font-semibold text-slate-700">{report.postAuthorName}</span>
            </p>
          )}
        </div>

        {/* Cột phải: Thông tin vi phạm & hành động */}
        <div className="flex flex-col justify-between gap-4 border-t border-slate-100 bg-slate-50/75 p-5 lg:border-l lg:border-t-0">
          <div className="space-y-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
              <Flag size={12} />
              {REPORT_REASONS[report.reason] || report.reason}
            </span>
            <p className="text-[11px] text-slate-500">
              Báo cáo lúc {formatTime(report.createdAt)}
            </p>
            {report.pendingReportCount > 0 && (
              <p className="text-[11px] font-semibold text-rose-600">
                Còn {report.pendingReportCount} báo cáo chờ xử lý
              </p>
            )}
            {report.description && (
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                <ExpandableText lines={3} className="text-xs leading-relaxed text-slate-700">
                  “{report.description}”
                </ExpandableText>
              </div>
            )}
            {!pending && report.resolutionNote && (
              <p className="text-xs text-slate-600">
                <span className="font-semibold">Ghi chú xử lý:</span> {report.resolutionNote}
              </p>
            )}
          </div>

          <div className="space-y-2 border-t border-slate-200/70 pt-3">
            {pending && (
              <>
                <ActionButton
                  tone="danger"
                  icon={EyeOff}
                  fullWidth
                  onClick={() => openReportDecision(report, "hide")}
                >
                  Xác nhận và ẩn bài
                </ActionButton>
                <div className="grid grid-cols-2 gap-2">
                  <ActionButton
                    tone="warning"
                    icon={CheckCircle2}
                    fullWidth
                    onClick={() => openReportDecision(report, "keep")}
                  >
                    Giữ bài
                  </ActionButton>
                  <ActionButton
                    tone="neutral"
                    icon={X}
                    fullWidth
                    onClick={() => openReportDecision(report, "dismiss")}
                  >
                    Bác bỏ
                  </ActionButton>
                </div>
              </>
            )}
            {report.postHidden && (
              <ActionButton
                tone="success"
                icon={Eye}
                fullWidth
                onClick={() => unhidePost(report)}
              >
                Hiện lại bài
              </ActionButton>
            )}
          </div>
        </div>
      </article>
    );
  };

  const renderCommentReportCard = (report) => {
    const pending = report.status === "PENDING";
    return (
      <article
        key={report.id}
        className="grid grid-cols-1 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs transition hover:border-slate-300 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]"
      >
        {/* Cột trái: Bình luận bị báo cáo */}
        <div className="min-w-0 space-y-3 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Bình luận bị báo cáo
            </span>
            {report.commentHidden && (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                <EyeOff size={11} />
                Đang ẩn
              </span>
            )}
          </div>

          {report.commentContent != null && (
            <div className="flex items-start gap-3">
              <Avatar name={report.commentAuthorName} url={report.commentAuthorAvatarUrl} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-slate-900">
                  {report.commentAuthorName || "Du khách"}
                  <span className="ml-2 text-[11px] font-normal text-slate-500">
                    {formatTime(report.commentCreatedAt)}
                  </span>
                </p>
                <ExpandableText lines={4} className="mt-1 text-sm leading-relaxed text-slate-700">
                  {report.commentContent}
                </ExpandableText>
              </div>
            </div>
          )}

          {report.postTitle && (
            <p className="text-xs text-slate-500">
              Trong bài: <span className="font-semibold text-slate-700">{report.postTitle}</span>
            </p>
          )}
        </div>

        {/* Cột phải: Thông tin báo cáo & hành động */}
        <div className="flex flex-col justify-between gap-4 border-t border-slate-100 bg-slate-50/75 p-5 lg:border-l lg:border-t-0">
          <div className="space-y-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700">
              <Flag size={12} />
              {REPORT_REASONS[report.reason] || report.reason}
            </span>
            <p className="text-[11px] text-slate-500">
              Báo cáo lúc {formatTime(report.createdAt)}
            </p>
            {report.pendingReportCount > 1 && (
              <p className="text-[11px] font-semibold text-rose-600">
                Có {report.pendingReportCount} báo cáo chờ xử lý
              </p>
            )}
            {report.description && (
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                <ExpandableText lines={3} className="text-xs leading-relaxed text-slate-700">
                  “{report.description}”
                </ExpandableText>
              </div>
            )}
            {!pending && report.resolutionNote && (
              <p className="text-xs text-slate-600">
                <span className="font-semibold">Ghi chú xử lý:</span> {report.resolutionNote}
              </p>
            )}
          </div>

          {pending && (
            <div className="space-y-2 border-t border-slate-200/70 pt-3">
              <ActionButton
                tone="danger"
                icon={EyeOff}
                fullWidth
                onClick={() => openCommentDecision(report, "hide")}
              >
                Ẩn bình luận
              </ActionButton>
              <ActionButton
                tone="neutral"
                icon={XCircle}
                fullWidth
                onClick={() => openCommentDecision(report, "dismiss")}
              >
                Bác bỏ báo cáo
              </ActionButton>
            </div>
          )}
        </div>
      </article>
    );
  };

  const renderList = ({ state, data, render, empty, onRetry, onMore }) => {
    if (state.loading) return <Skeleton />;
    if (state.error && data.items.length === 0) {
      return (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-5 flex items-start gap-3">
          <AlertCircle size={18} className="text-rose-600 mt-0.5 shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-rose-800">Không tải được dữ liệu</p>
            <p className="text-xs text-rose-700 mt-0.5 break-words">{state.error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-2 text-xs font-medium text-rose-800 underline cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        </div>
      );
    }
    if (data.items.length === 0) return empty;
    return (
      <div className="space-y-4">
        {data.items.map(render)}
        {data.hasMore && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={onMore}
              disabled={state.more}
              className="px-5 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {state.more && <Loader2 size={14} className="animate-spin" />}
              {state.more ? "Đang tải..." : "Xem thêm"}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="h-full min-h-0 flex flex-col gap-4 overflow-hidden animate-in fade-in-50 duration-200">
      {/* ── TIÊU ĐỀ ───────────────────────────────────────────── */}
      <div className="shrink-0">
        <PageHeader
          title="Duyệt Bài Viết Cộng Đồng"
        >
          <button
            type="button"
            onClick={refreshAll}
            disabled={postsState.loading || reportsState.loading}
            className="h-9 px-3.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-[13px] flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            title="Làm mới danh sách"
          >
            <RefreshCw
              size={14}
              className={postsState.loading || reportsState.loading ? "animate-spin" : ""}
            />
            <span className="hidden sm:inline">Làm mới</span>
          </button>
        </PageHeader>
      </div>

      {/* ── Gộp KPI + Chuyển mục (3 cột trải đều 100%, bỏ thanh tab lặp lại) ── */}
      <section className="shrink-0 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          {
            id: "posts",
            icon: MessageSquare,
            label: "Bài viết cộng đồng",
            value: pendingPostTotal,
            unit: "bài chờ duyệt",
            iconBg: "bg-amber-50 text-amber-600",
          },
          {
            id: "reports",
            icon: Flag,
            label: "Báo cáo vi phạm",
            value: pendingReportTotal,
            unit: "báo cáo chờ xử lý",
            iconBg: "bg-rose-50 text-rose-600",
          },
          {
            id: "comments",
            icon: MessagesSquare,
            label: "Bình luận bị báo cáo",
            value: pendingCommentTotal,
            unit: "báo cáo chờ xử lý",
            iconBg: "bg-rose-50 text-rose-600",
          },
        ].map(({ id, icon: Icon, label, value, unit, iconBg }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setActiveTab(id);
                setSearchQuery("");
              }}
              aria-pressed={active}
              className={`group flex items-center gap-3.5 rounded-2xl border p-4 text-left transition cursor-pointer ${
                active
                  ? "border-indigo-500 bg-indigo-50/50 ring-2 ring-indigo-100 shadow-xs"
                  : "border-slate-200 bg-white hover:border-indigo-200 hover:bg-slate-50/70"
              }`}
            >
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition ${
                  active ? "bg-indigo-600 text-white shadow-xs" : iconBg
                }`}
              >
                <Icon size={19} />
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-xs font-semibold ${active ? "text-indigo-900" : "text-slate-500"}`}>
                  {label}
                </span>
                <span className="mt-0.5 flex items-baseline gap-1.5">
                  <span className="text-xl font-extrabold tabular-nums text-slate-900">{value}</span>
                  <span className="truncate text-xs text-slate-500">{unit}</span>
                </span>
              </span>
            </button>
          );
        })}
      </section>

      {/* ── DANH SÁCH (thanh công cụ gọn + vùng cuộn) ──────────── */}
      <section className="flex-1 min-h-0 flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-slate-50/50 shadow-xs">
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 bg-white px-4 py-3">
          <label className="flex w-full max-w-sm items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 transition focus-within:border-indigo-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-indigo-500/15">
            <Search size={14} className="shrink-0 text-slate-400" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo tiêu đề, tác giả, nội dung..."
              className="w-full bg-transparent py-1.5 text-xs text-slate-800 outline-none placeholder:text-slate-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Xóa tìm kiếm"
              >
                <X size={13} />
              </button>
            )}
          </label>

          {activeTab === "posts" && (
            <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
              {POST_STATUS_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => changePostStatus(tab.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                    postStatus === tab.id
                      ? "bg-white text-indigo-700 shadow-xs"
                      : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {(activeTab === "reports" || activeTab === "comments") && (
            <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
              {REPORT_STATUS_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => changeReportStatus(tab.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all ${
                    (activeTab === "comments" ? commentStatus : reportStatus) === tab.id
                      ? "bg-white text-indigo-700 shadow-xs"
                      : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain [scrollbar-gutter:stable] p-4 sm:p-5">
          {activeTab === "posts" &&
            renderList({
              state: postsState,
              data: {
                ...posts,
                items: searchQuery.trim()
                  ? posts.items.filter((p) =>
                      `${p.title} ${p.content} ${p.authorName} ${p.tourTitle}`
                        .toLowerCase()
                        .includes(searchQuery.trim().toLowerCase())
                    )
                  : posts.items,
              },
              render: renderPostCard,
              onRetry: () => loadPosts(postStatus, 0),
              onMore: () => loadPosts(postStatus, posts.page + 1),
              empty: (
                <EmptyState
                  icon={Inbox}
                  title={
                    searchQuery.trim()
                      ? "Không tìm thấy bài viết phù hợp"
                      : postStatus === "PENDING_REVIEW"
                      ? "Không có bài nào đang chờ duyệt"
                      : postStatus === "PUBLISHED"
                      ? "Chưa có bài viết nào đã duyệt"
                      : postStatus === "NEEDS_REVISION"
                      ? "Không có bài viết nào cần chỉnh sửa"
                      : "Không có bài viết nào bị từ chối"
                  }
                  text={
                    searchQuery.trim()
                      ? "Thử thay đổi từ khóa tìm kiếm."
                      : postStatus === "PENDING_REVIEW"
                      ? "Bài chia sẻ trải nghiệm mới của du khách sẽ xuất hiện tại đây để bạn xem xét."
                      : undefined
                  }
                />
              ),
            })}

          {activeTab === "reports" &&
            renderList({
              state: reportsState,
              data: {
                ...reports,
                items: searchQuery.trim()
                  ? reports.items.filter((r) =>
                      `${r.postTitle} ${r.postContentPreview} ${r.postAuthorName} ${r.description}`
                        .toLowerCase()
                        .includes(searchQuery.trim().toLowerCase())
                    )
                  : reports.items,
              },
              render: renderReportCard,
              onRetry: () => loadReports(reportStatus, 0),
              onMore: () => loadReports(reportStatus, reports.page + 1),
              empty: (
                <EmptyState
                  icon={Flag}
                  title={
                    searchQuery.trim()
                      ? "Không tìm thấy báo cáo phù hợp"
                      : reportStatus === "PENDING"
                      ? "Không có báo cáo nào cần xử lý"
                      : "Chưa có báo cáo ở mục này"
                  }
                  text={
                    !searchQuery.trim() && reportStatus === "PENDING"
                      ? "Báo cáo vi phạm từ cộng đồng sẽ xuất hiện tại đây."
                      : undefined
                  }
                />
              ),
            })}

          {activeTab === "comments" &&
            renderList({
              state: commentState,
              data: {
                ...commentReports,
                items: searchQuery.trim()
                  ? commentReports.items.filter((r) =>
                      `${r.commentContent} ${r.commentAuthorName} ${r.postTitle} ${r.description}`
                        .toLowerCase()
                        .includes(searchQuery.trim().toLowerCase())
                    )
                  : commentReports.items,
              },
              render: renderCommentReportCard,
              onRetry: () => loadCommentReports(commentStatus, 0),
              onMore: () => loadCommentReports(commentStatus, commentReports.page + 1),
              empty: (
                <EmptyState
                  icon={MessagesSquare}
                  title={
                    searchQuery.trim()
                      ? "Không tìm thấy bình luận phù hợp"
                      : commentStatus === "PENDING"
                      ? "Không có bình luận nào bị báo cáo"
                      : "Chưa có báo cáo ở mục này"
                  }
                  text={
                    !searchQuery.trim() && commentStatus === "PENDING"
                      ? "Bình luận hiện ngay khi đăng. Khi cộng đồng báo cáo một bình luận, nó sẽ xuất hiện tại đây."
                      : undefined
                  }
                />
              ),
            })}
        </div>
      </section>

      <NoteDialog
        key={dialog ? `${dialog.kind}-${dialog.post?.id ?? dialog.report?.id}-${dialog.action ?? dialog.mode}` : "closed"}
        config={dialog}
        busy={busy}
        onClose={() => setDialog(null)}
        onConfirm={handleDialogConfirm}
      />
      {confirmDialog}

      {toast && (
        <div
          role="status"
          className={`fixed top-5 right-5 z-[70] max-w-sm px-4 py-3 rounded-2xl shadow-lg text-xs font-medium flex items-start gap-2 ${
            toast.type === "error" ? "bg-rose-700 text-white" : "bg-slate-900 text-white"
          }`}
        >
          {toast.type === "error" ? (
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-400" />
          )}
          <span className="leading-relaxed">{toast.message}</span>
        </div>
      )}
    </div>
  );
}
