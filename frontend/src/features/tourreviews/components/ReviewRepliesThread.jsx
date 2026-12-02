"use client";
/* eslint-disable @next/next/no-img-element -- avatar từ Cloudinary */

import { useEffect, useState } from "react";
import { CornerDownRight, Loader2, Send, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import { shortDate } from "@/features/tourist/utils";
import tourReviewService from "../services/tourReviewService";

export default function ReviewRepliesThread({
  reviewId,
  legacyProviderReply = null,
  legacyProviderRepliedByName = null,
  canReply = false,
  currentUserId = null,
}) {
  const { locale } = useI18n();
  const [replies, setReplies] = useState([]);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!reviewId) return;
    let active = true;
    tourReviewService
      .listReplies(reviewId)
      .then((list) => {
        if (active) setReplies(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (active) setReplies([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reviewId]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const content = draft.trim();
    if (!content || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const created = await tourReviewService.addReply(reviewId, content);
      if (created) {
        setReplies((prev) => [...prev, created]);
      }
      setDraft("");
      setComposerOpen(false);
    } catch (err) {
      setError(
        err?.payload?.message ||
          err?.message ||
          "Không thể gửi phản hồi lúc này."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (replyId) => {
    if (deletingId) return;
    setDeletingId(replyId);
    setError("");
    try {
      await tourReviewService.deleteReply(reviewId, replyId);
      setReplies((prev) => prev.filter((item) => item.id !== replyId));
    } catch (err) {
      setError(
        err?.payload?.message ||
          err?.message ||
          "Không thể xóa phản hồi lúc này."
      );
    } finally {
      setDeletingId(null);
    }
  };

  const showLegacy = !loading && replies.length === 0 && Boolean(legacyProviderReply);
  const hasContent = replies.length > 0 || showLegacy;

  if (!loading && !hasContent && !canReply) {
    return null;
  }

  return (
    <div className="mt-3 space-y-2.5">
      {hasContent && (
        <div className="space-y-2 border-l-2 border-teal-200/80 pl-3">
          {showLegacy ? (
            <div className="rounded-xl border border-teal-100 bg-teal-50/60 px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-bold text-slate-900">
                  {legacyProviderRepliedByName || "Nhà cung cấp tour"}
                </span>
                <span className="rounded-full bg-teal-700/10 px-2 py-0.5 text-[10px] font-bold text-teal-800">
                  Nhà tour
                </span>
              </div>
              <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-slate-700">
                {legacyProviderReply}
              </p>
            </div>
          ) : (
            replies.map((item) => {
              const isProvider = item.authorRole === "PROVIDER";
              const isOwn =
                currentUserId != null &&
                item.authorId != null &&
                Number(currentUserId) === Number(item.authorId);
              return (
                <div
                  key={item.id}
                  className={
                    isProvider
                      ? "rounded-xl border border-teal-100 bg-teal-50/60 px-3 py-2.5"
                      : "rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5"
                  }
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {item.authorAvatarUrl ? (
                        <img
                          src={item.authorAvatarUrl}
                          alt=""
                          className="h-6 w-6 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <span
                          className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold ${
                            isProvider
                              ? "bg-teal-100 text-teal-800"
                              : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {(item.authorName || "U").slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-bold text-slate-900">
                          {item.authorName || (isProvider ? "Nhà tour" : "Người đánh giá")}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            isProvider
                              ? "bg-teal-700/10 text-teal-800"
                              : "bg-slate-200/80 text-slate-700"
                          }`}
                        >
                          {isProvider ? "Nhà tour" : "Người đánh giá"}
                        </span>
                        {item.createdAt && (
                          <span className="text-[11px] text-slate-400">
                            · {shortDate(item.createdAt, locale)}
                          </span>
                        )}
                      </div>
                    </div>

                    {isOwn && (
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => handleDelete(item.id)}
                        aria-label="Xóa phản hồi"
                        className="inline-flex cursor-pointer items-center rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                      >
                        {deletingId === item.id ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <Trash2 size={12} />
                        )}
                      </button>
                    )}
                  </div>
                  <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-slate-700">
                    {item.replyContent}
                  </p>
                </div>
              );
            })
          )}
        </div>
      )}

      {error && (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700">
          {error}
        </p>
      )}

      {canReply && (
        <div>
          {!composerOpen ? (
            <button
              type="button"
              onClick={() => {
                setError("");
                setComposerOpen(true);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-teal-700 transition hover:bg-teal-50"
            >
              <CornerDownRight size={13} />
              Trả lời đánh giá
            </button>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  maxLength={1000}
                  placeholder="Viết phản hồi trao đổi..."
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none transition focus:border-teal-600"
                />
                <button
                  type="submit"
                  disabled={!draft.trim() || submitting}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl bg-teal-700 px-3 py-2 text-xs font-bold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Send size={13} />
                  )}
                  Gửi
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setComposerOpen(false);
                    setDraft("");
                    setError("");
                  }}
                  className="cursor-pointer rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-500 transition hover:bg-slate-100"
                >
                  Hủy
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
