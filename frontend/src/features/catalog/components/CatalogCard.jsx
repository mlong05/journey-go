"use client";

import React, { useEffect, useRef, useState } from "react";
import { Plus, Loader2, Trash2, RotateCcw, Pencil, Check, X, ImagePlus } from "lucide-react";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import PaginationBar from "@/components/ui/PaginationBar";
import CoverImageField from "@/features/destination/components/CoverImageField";
import { LimitedField } from "@/components/ui/LimitedField";
import { PAGE_SIZE } from "@/lib/pagination";

/** Bộ màu cố định (Tailwind cần class tĩnh). */
const ACCENTS = {
  rose: { icon: "text-rose-600", btn: "bg-rose-600 hover:bg-rose-700", tab: "bg-rose-600", ring: "focus:ring-rose-500/20", hover: "hover:text-rose-700 hover:bg-rose-50" },
  teal: { icon: "text-teal-600", btn: "bg-teal-600 hover:bg-teal-700", tab: "bg-teal-700", ring: "focus:ring-teal-500/20", hover: "hover:text-teal-700 hover:bg-teal-50" },
  indigo: { icon: "text-indigo-600", btn: "bg-indigo-600 hover:bg-indigo-700", tab: "bg-indigo-700", ring: "focus:ring-indigo-500/20", hover: "hover:text-indigo-700 hover:bg-indigo-50" },
};

/** Nút thao tác dạng icon ở cuối mỗi dòng (có tooltip + aria-label). */
function IconButton({ title, onClick, className = "", children }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick}
      className={`w-8 h-8 rounded-lg border border-slate-200 bg-white inline-flex items-center justify-center transition-colors cursor-pointer ${className}`}>
      {children}
    </button>
  );
}

/**
 * Quản lý một danh mục dạng tên + slug (khu vực, chủ đề): thêm, đổi tên, xóa mềm, khôi phục.
 * service: { getAll, getDeleted, create({name}), update(id, {name}), delete(id), restore(id) }
 */
export default function CatalogCard({
  service, title, description, Icon, accent = "teal", noun, placeholder, deleteHint,
}) {
  const a = ACCENTS[accent] || ACCENTS.teal;
  const [items, setItems] = useState([]);
  const [deleted, setDeleted] = useState([]);
  const [tab, setTab] = useState("active");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState(null); // { id, name }
  const [photo, setPhoto] = useState(null); // { id, name, imageUrl, imageCredit } — đang sửa ảnh đại diện
  const [error, setError] = useState("");
  const [page, setPage] = useState(0); // 0-based
  const inputRef = useRef(null);
  const { confirm, confirmDialog } = useConfirm();

  const fetchAll = () =>
    Promise.all([service.getAll().catch(() => []), service.getDeleted().catch(() => [])]);

  useEffect(() => {
    let alive = true;
    fetchAll()
      .then(([act, del]) => { if (alive) { setItems(act || []); setDeleted(del || []); } })
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service]);

  const run = async (fn) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      const [act, del] = await fetchAll();
      setItems(act || []);
      setDeleted(del || []);
      return true;
    } catch (err) {
      setError(err?.message || "Thao tác thất bại.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    const value = name.trim();
    if (!value) {
      setError(`Vui lòng nhập tên ${noun} trước khi thêm.`);
      inputRef.current?.focus();
      return;
    }
    if (await run(() => service.create({ name: value }))) setName("");
  };

  const remove = async (item) => {
    const ok = await confirm({
      tone: "danger", icon: "trash", title: `Chuyển ${noun} vào thùng rác?`, subject: item.name,
      description: deleteHint, confirmLabel: `Xóa ${noun}`,
    });
    if (ok) run(() => service.delete(item.id));
  };

  const saveEdit = async () => {
    const value = editing?.name.trim() || "";
    if (!value) {
      setError(`Tên ${noun} không được để trống.`);
      return;
    }
    if (await run(() => service.update(editing.id, { name: value }))) setEditing(null);
  };

  const savePhoto = async () => {
    if (!photo) return;
    const changed = (photo.imageUrl || "") !== photo.originalUrl;
    const ok = await run(() => service.update(photo.id, {
      name: photo.name,
      imageUrl: photo.imageUrl || "",
      // Đổi / bỏ ảnh thì xóa ghi nguồn cũ (thuộc ảnh trước); giữ nguyên ảnh thì không đụng tới
      ...(changed ? { imageCredit: "" } : {}),
    }));
    if (ok) setPhoto(null);
  };

  const rows = tab === "active" ? items : deleted;
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1); // xóa bớt dòng ở trang cuối → tự lùi trang
  const pageRows = rows.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const editingId = editing?.id ?? null;
  const switchTab = (next) => { setTab(next); setPage(0); setEditing(null); setPhoto(null); };
  const openPhoto = (item) => setPhoto(photo?.id === item.id ? null : {
    id: item.id, name: item.name, imageUrl: item.imageUrl || "", originalUrl: item.imageUrl || "",
  });

  return (
    <div className="h-full min-h-0 flex flex-col gap-4 bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/90 shadow-2xs">
      {confirmDialog}
      <div className="shrink-0 flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2">
            {Icon && <Icon size={16} className={a.icon} />}
            <h3 className="text-sm font-bold text-slate-900">{title}</h3>
          </div>
          {description && <p className="text-xs text-slate-400 mt-0.5">{description}</p>}
        </div>
        <div className="flex items-center gap-2">
          <LimitedField as="input" counter="near" limit={150} ref={inputRef} type="text" value={name}
            onChange={(e) => { setName(e.target.value); if (error) setError(""); }}
            onKeyDown={(e) => e.key === "Enter" && add()} placeholder={placeholder}
            wrapperClassName="w-64" className={`w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 ${a.ring}`} />
          <button type="button" disabled={busy} onClick={() => add()}
            className={`px-3.5 py-1.5 rounded-xl ${a.btn} text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0`}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={14} />} Thêm {noun}
          </button>
        </div>
      </div>

      <div className="shrink-0 flex items-center gap-2">
        <button type="button" onClick={() => switchTab("active")}
          className={`px-3 py-1 rounded-xl text-xs font-bold cursor-pointer ${tab === "active" ? `${a.tab} text-white` : "bg-slate-100 text-slate-600"}`}>
          Đang hoạt động ({items.length})
        </button>
        <button type="button" onClick={() => switchTab("deleted")}
          className={`px-3 py-1 rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1 ${tab === "deleted" ? "bg-rose-600 text-white" : "bg-slate-100 text-slate-600"}`}>
          <Trash2 size={12} /> Thùng rác ({deleted.length})
        </button>
      </div>
      {error && <p className="shrink-0 text-xs font-bold text-rose-600">{error}</p>}

      {loading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-slate-400 text-xs font-bold"><Loader2 size={16} className="animate-spin" />Đang tải…</div>
      ) : rows.length === 0 ? (
        <div className="py-8 text-center text-slate-400 text-xs">
          {tab === "active" ? `Chưa có ${noun} nào. Nhập tên ở trên để thêm.` : "Thùng rác trống."}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col rounded-xl border border-slate-200 overflow-hidden">
        {/* Danh sách tự cuộn khi dài; thanh phân trang luôn ở dưới */}
        <ul className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 [scrollbar-width:thin] [scrollbar-color:#cbd5e1_transparent]">
          {pageRows.map((item, idx) => (
            <li key={item.id} className={item.deleted ? "bg-rose-50/30" : "bg-white"}>
            <div className={`px-4 py-3 flex items-center gap-3 transition-colors ${item.deleted ? "" : "hover:bg-slate-50/70"}`}>
              <span className="w-7 shrink-0 text-xs font-bold text-slate-400 tabular-nums">{safePage * PAGE_SIZE + idx + 1}</span>
              {/* Ảnh đại diện (hiện trên trang chủ app); bấm để đổi */}
              <button type="button" disabled={item.deleted} onClick={() => openPhoto(item)}
                title={item.imageUrl ? "Đổi ảnh đại diện" : "Thêm ảnh đại diện"}
                aria-label={item.imageUrl ? `Đổi ảnh đại diện của ${item.name}` : `Thêm ảnh đại diện cho ${item.name}`}
                className={`w-14 h-10 shrink-0 rounded-lg overflow-hidden border cursor-pointer disabled:cursor-default ${item.imageUrl ? "border-slate-200" : "border-dashed border-slate-300 bg-slate-50 text-slate-400 hover:text-slate-600"} ${photo?.id === item.id ? "ring-2 ring-offset-1 ring-slate-400" : ""}`}>
                {item.imageUrl
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={item.imageUrl} alt="" className="w-full h-full object-cover" />
                  : <ImagePlus size={15} className="mx-auto" />}
              </button>
              {editingId === item.id ? (
                <LimitedField as="input" counter="near" limit={150} wrapperClassName="flex-1" autoFocus value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  onKeyDown={(e) => { if (e.key === "Enter") saveEdit(); if (e.key === "Escape") setEditing(null); }}
                  className={`w-full px-3 py-1.5 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 ${a.ring}`} />
              ) : (
                <p className="flex-1 min-w-0 font-bold text-slate-900 text-sm truncate">{item.name}</p>
              )}
              <div className="flex items-center gap-1.5 shrink-0">
                {item.deleted ? (
                  <IconButton title="Khôi phục" onClick={() => run(() => service.restore(item.id))}
                    className="text-emerald-700 hover:bg-emerald-50 hover:border-emerald-200">
                    <RotateCcw size={14} />
                  </IconButton>
                ) : editingId === item.id ? (
                  <>
                    <IconButton title="Lưu" onClick={saveEdit} className="text-emerald-700 hover:bg-emerald-50 hover:border-emerald-200">
                      <Check size={15} />
                    </IconButton>
                    <IconButton title="Hủy" onClick={() => setEditing(null)} className="text-slate-500 hover:bg-slate-100">
                      <X size={15} />
                    </IconButton>
                  </>
                ) : (
                  <>
                    <IconButton title="Đổi tên" onClick={() => setEditing({ id: item.id, name: item.name })} className={`text-slate-500 ${a.hover}`}>
                      <Pencil size={14} />
                    </IconButton>
                    <IconButton title="Chuyển vào thùng rác" onClick={() => remove(item)}
                      className="text-slate-500 hover:text-rose-700 hover:bg-rose-50 hover:border-rose-200">
                      <Trash2 size={14} />
                    </IconButton>
                  </>
                )}
              </div>
            </div>
            {photo?.id === item.id && (
              <div className="px-4 pb-4 pl-[4.5rem] max-w-[400px] space-y-3">
                <CoverImageField value={photo.imageUrl} onChange={(url) => setPhoto({ ...photo, imageUrl: url })}
                  disabled={busy} label="Ảnh đại diện" folder="journeygo/catalog" iconClassName={a.icon}
                  hint="Dùng ảnh chụp thật, khổ ngang. Hiện trên trang chủ app du khách."
                  emptyText="Tải ảnh đại diện lên" emptyHint="Ảnh ngang, tối đa 10MB · hiện ở trang chủ app" />
                <div>
                  <div className="flex gap-2">
                    <button type="button" disabled={busy} onClick={savePhoto}
                      className={`px-3.5 py-1.5 rounded-xl ${a.btn} text-white font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50`}>
                      {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={14} />} Lưu ảnh
                    </button>
                    <button type="button" onClick={() => setPhoto(null)}
                      className="px-3.5 py-1.5 rounded-xl bg-slate-100 text-slate-600 font-bold text-xs cursor-pointer">
                      Hủy
                    </button>
                  </div>
                </div>
              </div>
            )}
            </li>
          ))}
        </ul>
        <div className="shrink-0">
          <PaginationBar page={safePage} totalPages={totalPages} totalElements={rows.length} unit={noun}
          onChange={setPage} />
        </div>
        </div>
      )}
    </div>
  );
}
