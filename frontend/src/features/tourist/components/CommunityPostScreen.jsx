"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, AlertTriangle, MessageCircle, Send, Flag, Trash2, PenLine, CornerDownRight, X } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { useI18n, translate, getLocale } from "@/i18n";
import { LimitedField } from "@/components/ui/LimitedField";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import TouristShell from "./TouristShell";
import Breadcrumbs from "./Breadcrumbs";
import { touristService } from "../services/touristService";
import { PostCard } from "./CommunityScreen";
import CommunityReportDialog from "./CommunityReportDialog";
import { GuidelinesCard } from "./CommunitySidebar";
import { Avatar, ExpandableText, timeAgo, fullDateTime } from "./CommunityUI";
import { useTouristSession } from "../hooks/useTouristSession";

const COMMENT_MAX = 1000;

/**
 * Trang /community/[id] — chi tiết bài viết + bình luận (bố cục 2 cột giống bảng tin).
 *
 * Bình luận được nạp riêng (`GET /community/posts/{id}/comments`) vì endpoint trả về
 * `Page<CommentResponse>` — khác với `myReaction`/`likesCount` đã có sẵn trong `PostResponse` của feed.
 */
export default function CommunityPostScreen({ postId }) {
  const router = useRouter();
  const { t, locale } = useI18n();
  const { user, canUseCommunity } = useTouristSession();
  const [post, setPost] = useState(null);
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [commentError, setCommentError] = useState("");
  // Báo cáo vi phạm — bài viết hoặc bình luận.
  const [reportTarget, setReportTarget] = useState(null); // { kind: "post" | "comment", id, subject }
  const [notice, setNotice] = useState("");
  const [deletingCommentId, setDeletingCommentId] = useState(null);
  const [replyingTo, setReplyingTo] = useState(null); // { parentId, authorName }
  const [expandedThreads, setExpandedThreads] = useState(() => new Set());
  const inputRef = useRef(null);
  const { confirm, confirmDialog } = useConfirm();

  const load = useCallback(() => Promise.all([
    touristService.communityPost(postId),
    touristService.communityComments(postId).catch(() => []),
  ]).then(([p, c]) => {
    setPost(p);
    setComments(c);
    setError("");
    setLoading(false);
  }).catch((err) => {
    if (err?.status === 404) {
      setPost(null);
      setError("");
    } else {
      setError(err?.message || translate(getLocale(), "community.errorLoadPost"));
    }
    setLoading(false);
  }), [postId]);
  useEffect(() => { load(); }, [load]);

  const toLogin = () => router.push(`${ROUTES.LOGIN}?callbackUrl=${encodeURIComponent(ROUTES.COMMUNITY_POST(postId))}`);

  const react = async () => {
    if (!canUseCommunity) { toLogin(); return; }
    try {
      const likes = await touristService.reactCommunityPost(postId);
      setPost((p) => (p ? {
        ...p,
        likesCount: typeof likes === "number" ? likes : p.likesCount,
        myReaction: p.myReaction === "LOVE" ? null : "LOVE",
      } : p));
    } catch (err) {
      setCommentError(err?.message || t("community.errorReact"));
    }
  };

  const startReply = (comment) => {
    if (!canUseCommunity) { toLogin(); return; }
    const parentId = comment.parentCommentId || comment.id;
    setReplyingTo({
      parentId,
      authorName: comment.authorName || t("community.traveler"),
    });
    setExpandedThreads((prev) => new Set(prev).add(parentId));
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const submitComment = async (e) => {
    e.preventDefault();
    const content = text.trim();
    if (!content) return;
    setBusy(true); setCommentError("");
    try {
      const created = await touristService.addCommunityComment(postId, content, {
        parentCommentId: replyingTo?.parentId ?? null,
        replyToAuthorName: replyingTo?.authorName ?? null,
      });
      setComments((list) => [...list, created]);
      if (replyingTo?.parentId) {
        setExpandedThreads((prev) => new Set(prev).add(replyingTo.parentId));
      }
      setText("");
      setReplyingTo(null);
      setPost((p) => (p ? { ...p, commentsCount: (p.commentsCount || 0) + 1 } : p));
    } catch (err) {
      setCommentError(err?.message || t("community.errorSendComment"));
    } finally {
      setBusy(false);
    }
  };

  /** Xoá bình luận của chính mình (nếu là bình luận gốc thì xóa luôn các phản hồi con). */
  const removeComment = async (comment) => {
    if (deletingCommentId) return;
    const ok = await confirm({
      tone: "danger",
      icon: "reject",
      title: t("community.delete"),
      description: String(comment.content || "").slice(0, 120),
      confirmLabel: t("community.delete"),
      cancelLabel: t("community.cancel"),
    });
    if (!ok) return;
    setDeletingCommentId(comment.id);
    try {
      await touristService.deleteCommunityComment(comment.id);
      let removedCount = 1;
      setComments((list) => {
        const next = list.filter((c) => c.id !== comment.id && c.parentCommentId !== comment.id);
        removedCount = Math.max(1, list.length - next.length);
        return next;
      });
      setPost((p) => (p ? { ...p, commentsCount: Math.max(0, (p.commentsCount || 0) - removedCount) } : p));
    } catch (err) {
      setCommentError(err?.message || t("community.errorDeleteComment"));
    } finally {
      setDeletingCommentId(null);
    }
  };

  /** Gom bình luận gốc và nhánh trả lời con (2 cấp). */
  const { rootComments, repliesByParent } = useMemo(() => {
    const roots = [];
    const byParent = new Map();
    const idSet = new Set(comments.map((c) => c.id));
    for (const c of comments) {
      if (c.parentCommentId && idSet.has(c.parentCommentId)) {
        const arr = byParent.get(c.parentCommentId) || [];
        arr.push(c);
        byParent.set(c.parentCommentId, arr);
      } else {
        roots.push(c);
      }
    }
    return { rootComments: roots, repliesByParent: byParent };
  }, [comments]);

  /** Gửi báo cáo vi phạm cho bài viết hoặc bình luận. */
  const submitReport = async ({ reason, description }) => {
    if (!reportTarget) return;
    if (reportTarget.kind === "comment") {
      await touristService.reportCommunityComment(reportTarget.id, { reason, description });
    } else {
      await touristService.reportCommunityPost(reportTarget.id, { reason, description });
    }
    setNotice(t("community.reportSuccess"));
  };

  const myId = user?.id ? String(user.id) : null;
  const isMyPost = post && myId && String(post.authorId) === myId;

  let body;
  if (loading) {
    body = (
      <div className="space-y-4" aria-busy="true">
        <div className="rounded-3xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-3"><div className="jg-shimmer h-11 w-11 rounded-full" /><div className="flex-1 space-y-2"><div className="jg-shimmer h-3 w-40 rounded" /><div className="jg-shimmer h-3 w-24 rounded" /></div></div>
          <div className="jg-shimmer mt-4 h-6 w-2/3 rounded" /><div className="jg-shimmer mt-3 h-3 w-full rounded" /><div className="jg-shimmer mt-2 h-3 w-5/6 rounded" />
          <div className="jg-shimmer mt-4 aspect-[16/9] w-full rounded-2xl" />
        </div>
      </div>
    );
  } else if (error) {
    body = <p role="alert" className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700"><AlertTriangle size={16} />{error}</p>;
  } else if (!post) {
    body = (
      <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center">
        <p className="font-bold text-slate-700">{t("community.postNotFoundTitle")}</p>
        <p className="mt-1 text-sm text-slate-500">{t("community.postNotFoundDesc")}</p>
        <Link href={ROUTES.COMMUNITY} className="mt-4 inline-flex rounded-xl bg-teal-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-teal-800">{t("community.backToFeed")}</Link>
      </div>
    );
  } else {
    body = (
      <div className="space-y-4">
        <PostCard post={post} full onReact={react}
          // ⚠️ Backend không cho báo cáo bài của chính mình ⇒ ẩn mục báo cáo cho bài đó.
          onReport={!canUseCommunity || isMyPost ? undefined : () => setReportTarget({ kind: "post", id: post.id, subject: post.title })} />

        {isMyPost && (
          <Link href={ROUTES.ACCOUNT_POSTS} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-teal-800">
            <PenLine size={13} />{t("community.manageMyPosts")}
          </Link>
        )}

        {notice && <p role="status" className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">{notice}</p>}

        <section className="rounded-3xl border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby="comments-title">
          <h2 id="comments-title" className="flex items-center gap-2 font-extrabold text-slate-900">
            <MessageCircle size={17} className="text-teal-700" />{t("community.comments")} <span className="text-slate-400">({comments.length})</span>
          </h2>

          {canUseCommunity ? (
            <div className="mt-4">
              {replyingTo && (
                <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-xs font-semibold text-teal-800">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <CornerDownRight size={13} className="shrink-0" />
                    {t("community.replyingTo")} <b className="font-bold">{replyingTo.authorName}</b>
                  </span>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    aria-label={t("community.cancelReplyAria")}
                    className="grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded-full text-teal-700 hover:bg-teal-100"
                  >
                    <X size={12} />
                  </button>
                </div>
              )}
              <form onSubmit={submitComment} className="flex items-start gap-3">
                <Avatar name={user?.fullName || t("community.you")} url={user?.avatarUrl} size={36} />
                <label htmlFor="comment-input" className="sr-only">{t("community.writeCommentLabel")}</label>
                <LimitedField
                  ref={inputRef}
                  as="textarea"
                  counter="near"
                  limit={COMMENT_MAX}
                  wrapperClassName="flex-1"
                  id="comment-input"
                  rows={2}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={replyingTo ? t("community.replyPlaceholder", { name: replyingTo.authorName }) : t("community.commentPlaceholder")}
                  className="w-full resize-none rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20"
                />
                <button
                  type="submit"
                  disabled={busy || !text.trim()}
                  aria-label={t("community.sendComment")}
                  className="grid h-[42px] w-[42px] shrink-0 cursor-pointer place-items-center rounded-xl bg-teal-700 text-white transition hover:bg-teal-800 disabled:opacity-40"
                >
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                </button>
              </form>
            </div>
          ) : (
            <button type="button" onClick={toLogin} className="mt-4 w-full cursor-pointer rounded-xl border border-dashed border-slate-300 py-3 text-sm font-semibold text-slate-600 hover:border-teal-300 hover:text-teal-800">
              {t("community.loginToComment")}
            </button>
          )}
          {commentError && (
            <p role="alert" className="mt-2 flex items-start gap-1.5 text-sm font-semibold text-rose-600"><AlertTriangle size={15} className="mt-0.5 shrink-0" />{commentError}</p>
          )}

          <ul className="mt-5 space-y-4">
            {rootComments.length === 0 ? (
              <li className="rounded-2xl bg-slate-50 py-6 text-center text-sm text-slate-500">{t("community.noComments")}</li>
            ) : rootComments.map((c) => {
              const replies = repliesByParent.get(c.id) || [];
              const expanded = expandedThreads.has(c.id);
              const visibleReplies = expanded ? replies : replies.slice(0, 2);
              const hiddenCount = replies.length - visibleReplies.length;
              return (
                <li key={c.id} className="space-y-2.5">
                  <div className="flex gap-3">
                    <Avatar name={c.authorName || t("community.traveler")} url={c.authorAvatarUrl} size={36} />
                    <div className="min-w-0 flex-1">
                      <div className="rounded-2xl bg-slate-50 px-3.5 py-2.5">
                        <p className="text-sm font-bold text-slate-900">{c.authorName || t("community.traveler")}</p>
                        <ExpandableText text={c.content} lines={4} className="mt-0.5 text-sm leading-relaxed text-slate-700" />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 px-1 text-xs text-slate-400">
                        <span title={fullDateTime(c.createdAt, locale)}>{timeAgo(c.createdAt, t, locale)}</span>
                        <button
                          type="button"
                          onClick={() => startReply(c)}
                          className="inline-flex cursor-pointer items-center gap-1 font-semibold text-slate-500 hover:text-teal-700"
                        >
                          <CornerDownRight size={12} />Trả lời
                        </button>
                        {myId && String(c.authorId) === myId && (
                          <button
                            type="button"
                            disabled={deletingCommentId === c.id}
                            onClick={() => removeComment(c)}
                            className="inline-flex cursor-pointer items-center gap-1 font-semibold hover:text-rose-600 disabled:opacity-50"
                          >
                            <Trash2 size={12} />{t("community.delete")}
                          </button>
                        )}
                        {canUseCommunity && myId && String(c.authorId) !== myId && (
                          <button
                            type="button"
                            onClick={() => setReportTarget({ kind: "comment", id: c.id, subject: `“${String(c.content || "").slice(0, 80)}”` })}
                            className="inline-flex cursor-pointer items-center gap-1 font-semibold hover:text-rose-600"
                          >
                            <Flag size={12} />{t("community.report")}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Nhánh trả lời con */}
                  {replies.length > 0 && (
                    <div className="ml-5 space-y-2.5 border-l-2 border-slate-200/80 pl-4">
                      {visibleReplies.map((r) => (
                        <div key={r.id} className="flex gap-2.5">
                          <Avatar name={r.authorName || t("community.traveler")} url={r.authorAvatarUrl} size={28} />
                          <div className="min-w-0 flex-1">
                            <div className="rounded-2xl bg-slate-50/90 px-3 py-2">
                              <p className="text-xs font-bold text-slate-900">{r.authorName || t("community.traveler")}</p>
                              <p className="mt-0.5 whitespace-pre-line text-sm leading-relaxed text-slate-700">
                                {r.replyToAuthorName && (
                                  <span className="mr-1.5 font-semibold text-teal-700">@{r.replyToAuthorName}</span>
                                )}
                                {r.content}
                              </p>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-3 px-1 text-[11px] text-slate-400">
                              <span title={fullDateTime(r.createdAt, locale)}>{timeAgo(r.createdAt, t, locale)}</span>
                              <button
                                type="button"
                                onClick={() => startReply(r)}
                                className="inline-flex cursor-pointer items-center gap-1 font-semibold text-slate-500 hover:text-teal-700"
                              >
                                <CornerDownRight size={11} />Trả lời
                              </button>
                              {myId && String(r.authorId) === myId && (
                                <button
                                  type="button"
                                  disabled={deletingCommentId === r.id}
                                  onClick={() => removeComment(r)}
                                  className="inline-flex cursor-pointer items-center gap-1 font-semibold hover:text-rose-600 disabled:opacity-50"
                                >
                                  <Trash2 size={11} />{t("community.delete")}
                                </button>
                              )}
                              {canUseCommunity && myId && String(r.authorId) !== myId && (
                                <button
                                  type="button"
                                  onClick={() => setReportTarget({ kind: "comment", id: r.id, subject: `“${String(r.content || "").slice(0, 80)}”` })}
                                  className="inline-flex cursor-pointer items-center gap-1 font-semibold hover:text-rose-600"
                                >
                                  <Flag size={11} />{t("community.report")}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                      {hiddenCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedThreads((prev) => new Set(prev).add(c.id))}
                          className="inline-flex cursor-pointer items-center gap-1.5 px-1 text-xs font-bold text-teal-700 hover:text-teal-900"
                        >
                          <CornerDownRight size={12} />Xem thêm {hiddenCount} phản hồi
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    );
  }

  return (
    <TouristShell desktopFixed>
      <div className="mx-auto w-full max-w-wide px-4 py-5 sm:px-6 lg:px-8 lg:pb-10">
        <Breadcrumbs fallback={ROUTES.COMMUNITY} items={[{ label: t("nav.community"), href: ROUTES.COMMUNITY }, { label: post?.title || t("community.post") }]} />
        <div className="mt-4 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0">{body}</div>
          {/* Cột phải dính dưới menu như trang Cộng đồng — cuộn bằng thanh cuộn của trình duyệt */}
          <aside className="min-w-0 space-y-4 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto [scrollbar-width:none]">
            <section className="rounded-3xl border border-slate-200 bg-white p-4">
              <p className="text-sm font-extrabold text-slate-900">{t("community.alsoWentOnTour")}</p>
              <p className="mt-1 text-xs text-slate-500">{t("community.alsoWentOnTourDesc")}</p>
              <Link href={ROUTES.COMMUNITY} className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-orange-600 py-2.5 text-sm font-bold text-white hover:bg-orange-700">
                <PenLine size={15} />{t("community.writeOnFeed")}
              </Link>
            </section>
            <GuidelinesCard />
          </aside>
        </div>
      </div>

      {confirmDialog}

      <CommunityReportDialog
        key={reportTarget ? `report-${reportTarget.kind}-${reportTarget.id}` : "report-none"}
        open={Boolean(reportTarget)}
        subject={reportTarget?.subject}
        onClose={() => setReportTarget(null)}
        onSubmit={submitReport}
      />
    </TouristShell>
  );
}
