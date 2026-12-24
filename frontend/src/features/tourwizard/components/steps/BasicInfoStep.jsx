"use client";

import React, { useState } from "react";
import {
  Plus, Trash2, Sun, CalendarRange, Globe, Lock, Mail,
  FileText, ImageIcon, Info, ChevronDown, SlidersHorizontal, BedDouble, Ban,
} from "lucide-react";
import { Field, TextInput, TextArea, Select, NumberInput, ImageGallery, SingleImage } from "../FormKit";
import { issueFor } from "../../hooks/useTourDraft";
import { LIMITS, BANNED_TITLE_WORDS, NOTICE_SECTIONS } from "../../constants";
import { RevisionNoteBanner, isFieldNotesEdited, notesForField } from "../RevisionHighlight";

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ACC_OPTIONS = [
  "Khách sạn 3 sao hoặc tương đương (2 khách/phòng, lẻ ghép phòng 3)",
  "Khách sạn 4 sao hoặc tương đương (2 khách/phòng, lẻ ghép phòng 3)",
  "Khách sạn 5 sao hoặc tương đương (2 khách/phòng, lẻ ghép phòng 3)",
  "Homestay địa phương (phòng theo đoàn / 2–4 khách/phòng)",
  "Resort nghỉ dưỡng (2 khách/phòng)",
];

const isInvalidNights = (days, nights) =>
  days != null && days >= 2 && nights != null && (nights < days - 1 || nights > days);

/** Lỗi tên tour phía client — khớp TourSubmissionValidator.titleError ở backend. */
export function titleError(title) {
  const t = (title || "").trim();
  if (!t) return "Tên tour không được để trống";
  if (t.length < LIMITS.TITLE_MIN) return `Tên tour cần ít nhất ${LIMITS.TITLE_MIN} ký tự`;
  if (t.length > LIMITS.TITLE_MAX) return `Tên tour tối đa ${LIMITS.TITLE_MAX} ký tự`;
  const letters = (t.match(/\p{L}/gu) || []).length;
  if (letters >= 4 && t === t.toUpperCase() && t !== t.toLowerCase()) return "Tên tour không được viết hoa toàn bộ";
  const lower = t.toLowerCase();
  const banned = BANNED_TITLE_WORDS.find((w) => lower.includes(w));
  if (banned) return `Tên tour không được dùng từ "${banned}"`;
  return null;
}

function specificEmailError(visibility, email) {
  if (visibility !== "SPECIFIC_USER") return null;
  const trimmed = (email || "").trim();
  if (!trimmed) return "Vui lòng nhập email khách hàng cho tour riêng theo yêu cầu";
  if (!SIMPLE_EMAIL_RE.test(trimmed)) return "Email khách hàng không đúng định dạng";
  return null;
}

const fromTour = (tour) => ({
  title: tour.title || "",
  visibility: tour.visibility || "ALL",
  specificUserEmail: tour.specificUserEmail || "",
  tourRequestId: tour.tourRequestId ?? null,
  tourFormat: tour.tourFormat || "DAY_TRIP",
  durationMinutes: tour.durationMinutes ?? null,
  durationDays: tour.durationDays ?? null,
  durationNights: tour.durationNights ?? null,
  accommodationIncluded: tour.accommodationIncluded ?? null,
  accommodation: tour.accommodation || "",
  regionId: tour.region?.id ?? "",
  themeId: tour.theme?.id ?? "",
  description: tour.description || "",
  highlights: tour.highlights?.length ? [...tour.highlights] : ["", "", ""],
  // Ảnh bìa là ảnh riêng: tour soạn theo quy tắc cũ (ảnh bìa nằm trong bộ ảnh) ⇒ tách ra khỏi danh sách ảnh tour.
  images: (tour.images || []).filter((u) => u && u !== tour.coverImageUrl),
  coverImageUrl: tour.coverImageUrl || "",
  ...Object.fromEntries(NOTICE_SECTIONS.map((s) => [s.key, tour[s.key] || ""])),
});

const toBody = (f) => ({
  title: f.title.trim() || undefined,
  visibility: f.visibility || "ALL",
  specificUserEmail: f.visibility === "SPECIFIC_USER" ? (f.specificUserEmail?.trim() || null) : null,
  tourRequestId: f.tourRequestId ? Number(f.tourRequestId) : null,
  tourFormat: f.tourFormat,
  durationMinutes: f.tourFormat === "DAY_TRIP" ? (f.durationMinutes ?? null) : null,
  durationDays: f.tourFormat === "MULTI_DAY" ? f.durationDays : null,
  durationNights: f.tourFormat === "MULTI_DAY" ? f.durationNights : null,
  accommodationIncluded: f.tourFormat === "MULTI_DAY" && f.durationDays >= 2 ? f.accommodationIncluded : null,
  accommodation: f.tourFormat === "MULTI_DAY" && f.durationDays >= 2 && f.accommodationIncluded === true
    ? (f.accommodation?.trim() || null)
    : null,
  regionId: f.regionId === "" ? null : Number(f.regionId),
  themeId: f.themeId === "" ? null : Number(f.themeId),
  description: f.description,
  highlights: f.highlights.map((h) => h.trim()).filter(Boolean),
  images: f.images,
  coverImageUrl: f.coverImageUrl || null,
  ...Object.fromEntries(NOTICE_SECTIONS.map((s) => [s.key, f[s.key].trim() || null])),
});

function SectionCard({ Icon, title, subtitle, badge, reviewField, reviewNotes = [], reviewEdited = false, children }) {
  const flagged = reviewNotes.length > 0;
  return (
    <section
      data-review-field={reviewField}
      className={`rounded-2xl border p-4 space-y-3.5 transition-colors ${
        flagged
          ? reviewEdited
            ? "border-emerald-400 bg-emerald-50/50 ring-1 ring-emerald-200"
            : "border-rose-400 bg-rose-50/50 ring-1 ring-rose-200"
          : "border-slate-200/80 bg-slate-50/35"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl ring-1 ${
            flagged
              ? reviewEdited
                ? "bg-emerald-100 text-emerald-700 ring-emerald-200"
                : "bg-rose-100 text-rose-700 ring-rose-200"
              : "bg-emerald-50 text-emerald-700 ring-emerald-100"
          }`}>
            <Icon size={16} />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900">{title}</h3>
            {subtitle && <p className="text-[11px] text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
        </div>
        {badge}
      </div>
      <RevisionNoteBanner notes={reviewNotes} edited={reviewEdited} />
      {children}
    </section>
  );
}

export default function BasicInfoStep({ tour, regions, themes, issues, showErrors = true, readOnly, revisionNotes = [], editedNotesMap = {}, revisionTarget = null, onSave }) {
  const [form, setForm] = useState(() => fromTour(tour));
  const [touched, setTouched] = useState({});
  const titleNotes = notesForField(revisionNotes, "title");
  const descNotes = notesForField(revisionNotes, "description");
  const imageNotes = notesForField(revisionNotes, "images");
  const noticesNotes = notesForField(revisionNotes, "notices");
  const titleEdited = isFieldNotesEdited(titleNotes, editedNotesMap);
  const descEdited = isFieldNotesEdited(descNotes, editedNotesMap);
  const imageEdited = isFieldNotesEdited(imageNotes, editedNotesMap);
  const noticesEdited = isFieldNotesEdited(noticesNotes, editedNotesMap);
  const [noticesOpenManual, setNoticesOpenManual] = useState(null);
  const noticesOpen = noticesOpenManual ?? (noticesNotes.length > 0 || revisionTarget?.field === "notices");

  const markTouched = (field) => setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));

  const update = (patch, touchedFields = []) => {
    const next = { ...form, ...patch };
    setForm(next);
    if (touchedFields.length) {
      setTouched((prev) => {
        const copy = { ...prev };
        touchedFields.forEach((f) => { copy[f] = true; });
        return copy;
      });
    }
    if (readOnly) return;
    const invalidNights = next.tourFormat === "MULTI_DAY" && isInvalidNights(next.durationDays, next.durationNights);
    if (invalidNights) return; // backend sẽ từ chối — chờ sửa xong mới lưu
    const body = toBody(next);
    // Chỉ bỏ qua khi vượt quá giới hạn @Size(max = 80) của DTO; tên ngắn/sai quy tắc vẫn lưu nháp để backend validate chính xác.
    if ((next.title || "").trim().length > LIMITS.TITLE_MAX) body.title = undefined;
    if (specificEmailError(next.visibility, next.specificUserEmail)) body.specificUserEmail = undefined;
    onSave(body);
  };

  // Chỉ hiện lỗi khi người dùng đã bấm Tiếp tục (showErrors) hoặc đã tương tác với trường đó (touched[field]).
  const shouldShow = (field) => showErrors || Boolean(touched[field]);
  const err = (field) => (shouldShow(field) ? issueFor(issues, "BASIC_INFO", field) : null);

  const isMultiDay = form.tourFormat === "MULTI_DAY";
  const localTitleError = shouldShow("title") ? titleError(form.title) : null;
  const localEmailError = shouldShow("specificUserEmail") ? specificEmailError(form.visibility, form.specificUserEmail) : null;
  const localDescError = shouldShow("description") && form.description.trim().length > 0
    && form.description.trim().length < LIMITS.DESCRIPTION_MIN
    ? `Mô tả tour cần ít nhất ${LIMITS.DESCRIPTION_MIN} ký tự (hiện có ${form.description.trim().length})`
    : null;

  const nightsError =
    isMultiDay && isInvalidNights(form.durationDays, form.durationNights)
      ? `Tour ${form.durationDays} ngày phải có ${form.durationDays - 1} hoặc ${form.durationDays} đêm`
      : null;

  const filledNoticesCount = NOTICE_SECTIONS.filter((s) => form[s.key]?.trim()).length;
  const hasMultiDays = isMultiDay && form.durationDays != null && form.durationDays >= 2;
  const localAccChoiceError = hasMultiDays && shouldShow("accommodationIncluded") && form.accommodationIncluded == null
    ? "Vui lòng chọn tour nhiều ngày có bao gồm lưu trú hay không"
    : null;
  const localAccTypeError = hasMultiDays && form.accommodationIncluded === true && shouldShow("accommodation") && !form.accommodation?.trim()
    ? "Vui lòng chọn loại hình lưu trú cho tour nhiều ngày"
    : null;

  return (
    <div className="space-y-5">
      {/* 1. Thông tin chung */}
      <SectionCard
        Icon={SlidersHorizontal}
        title="Thông tin chung"
        subtitle="Tên gọi, hình thức tổ chức, thời lượng và phân loại của tour."
        reviewField="title"
        reviewNotes={titleNotes}
        reviewEdited={titleEdited}
      >
        <Field
          label="Tên tour"
          required
          hint={`Tối thiểu ${LIMITS.TITLE_MIN} ký tự. Không viết hoa toàn bộ, không dùng từ như "rẻ nhất", "độc quyền".`}
          error={localTitleError || err("title")}
        >
          <TextInput
            value={form.title}
            limit={LIMITS.TEXT.TITLE}
            counter="always"
            disabled={readOnly}
            placeholder="Ví dụ: Theo chân thợ mộc khám phá kiến trúc gỗ Hội An"
            onBlur={() => markTouched("title")}
            onChange={(e) => update({ title: e.target.value })}
            error={localTitleError || err("title")}
          />
        </Field>

        {/* Quyền hiển thị & Tour riêng theo yêu cầu — căn thẳng hàng với Hình thức tour */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-700 inline-flex items-center gap-1">
              Quyền xem và mua tour
              <span className="text-rose-500">*</span>
            </label>
            {form.tourRequestId && (
              <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                Gắn với yêu cầu #{form.tourRequestId}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[
              {
                key: "ALL",
                label: "Công khai (Tất cả)",
                desc: "Hiển thị công khai trên website cho mọi du khách tìm kiếm và đặt chỗ",
                Icon: Globe,
              },
              {
                key: "SPECIFIC_USER",
                label: "Tour riêng theo yêu cầu",
                desc: "Chỉ hiển thị và cho phép duy nhất khách hàng được chỉ định xem và thanh toán",
                Icon: Lock,
              },
            ].map(({ key, label, desc, Icon }) => {
              const active = form.visibility === key;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={readOnly}
                  onClick={() => update({ visibility: key })}
                  className={`p-3 rounded-xl border text-left flex items-start gap-2.5 cursor-pointer disabled:cursor-default transition active:scale-[0.99] ${
                    active
                      ? "border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-600/15"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <Icon size={17} className={active ? "text-emerald-700 mt-0.5 shrink-0" : "text-slate-400 mt-0.5 shrink-0"} />
                  <span>
                    <span className="block text-sm font-bold text-slate-800">{label}</span>
                    <span className="block text-[11px] text-slate-500 mt-0.5 leading-snug">{desc}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {form.visibility === "SPECIFIC_USER" && (
            <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5">
              <Field
                label="Email của khách hàng yêu cầu"
                required
                hint="Khi tour được duyệt, hệ thống sẽ gửi thông báo và mở quyền mua tour độc quyền cho tài khoản có email này."
                error={localEmailError || err("specificUserEmail")}
              >
                <div className="relative">
                  <Mail size={15} className="absolute left-3.5 top-3 text-slate-400" />
                  <input
                    type="email"
                    disabled={readOnly}
                    value={form.specificUserEmail || ""}
                    placeholder="VD: tourist@example.com"
                    onBlur={() => markTouched("specificUserEmail")}
                    onChange={(e) => update({ specificUserEmail: e.target.value })}
                    className={`w-full rounded-xl border pl-10 pr-3.5 py-2 text-sm text-slate-800 placeholder:text-slate-400 bg-white focus:outline-none focus:ring-2 disabled:bg-slate-100 ${
                      localEmailError || err("specificUserEmail")
                        ? "border-rose-300 focus:ring-rose-500/20"
                        : "border-slate-200 focus:border-emerald-500 focus:ring-emerald-500/20"
                    }`}
                  />
                </div>
              </Field>
            </div>
          )}
        </div>

        <Field label="Hình thức tour" required error={err("tourFormat")}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[
              { key: "DAY_TRIP", label: "Trong ngày", desc: "Diễn ra và kết thúc trong cùng 1 ngày", Icon: Sun },
              { key: "MULTI_DAY", label: "Nhiều ngày", desc: "Từ 2 ngày trở lên, nhập số ngày & số đêm", Icon: CalendarRange },
            ].map(({ key, label, desc, Icon }) => {
              const active = form.tourFormat === key;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={readOnly}
                  onClick={() => update({ tourFormat: key })}
                  className={`p-3 rounded-xl border text-left flex items-start gap-2.5 cursor-pointer disabled:cursor-default transition active:scale-[0.99] ${
                    active
                      ? "border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-600/15"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <Icon size={17} className={active ? "text-emerald-700 mt-0.5 shrink-0" : "text-slate-400 mt-0.5 shrink-0"} />
                  <span>
                    <span className="block text-sm font-bold text-slate-800">{label}</span>
                    <span className="block text-[11px] text-slate-500 mt-0.5">{desc}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Field>

        {isMultiDay && (
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-2.5 max-w-sm">
              <Field label="Số ngày" required error={err("durationDays")}>
                <NumberInput
                  value={form.durationDays}
                  min={2}
                  max={60}
                  suffix="ngày"
                  disabled={readOnly}
                  error={err("durationDays")}
                  onBlur={() => markTouched("durationDays")}
                  onChange={(v) => {
                    const patch = { durationDays: v };
                    // Tự đồng bộ số đêm = số ngày - 1 khi chưa nhập hoặc nằm ngoài [D-1, D].
                    if (v != null && v >= 2 && (form.durationNights == null || form.durationNights < v - 1 || form.durationNights > v)) {
                      patch.durationNights = v - 1;
                    }
                    update(patch, ["durationDays"]);
                  }}
                />
              </Field>
              <Field label="Số đêm" required error={nightsError || err("durationNights")}>
                <NumberInput
                  value={form.durationNights}
                  min={form.durationDays >= 2 ? form.durationDays - 1 : 1}
                  max={form.durationDays || 60}
                  suffix="đêm"
                  disabled={readOnly}
                  error={nightsError || err("durationNights")}
                  onBlur={() => markTouched("durationNights")}
                  onChange={(v) => update({ durationNights: v }, ["durationNights"])}
                />
              </Field>
            </div>
            <p className="text-[11px] text-slate-500">
              Số đêm hợp lệ bằng <b>số ngày − 1</b> (vd: 4N3Đ) hoặc bằng <b>số ngày</b> (nếu có đêm di chuyển trước ngày 1).
            </p>
          </div>
        )}

        {/* Lưu trú qua đêm — chỉ hiển thị khi tour Nhiều ngày đã nhập số ngày (>= 2) */}
        {hasMultiDays && (
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5 space-y-3">
            <Field
              label="Lưu trú qua đêm"
              required
              hint="Bắt buộc xác nhận tour có bao gồm chỗ ở qua đêm hay khách tự túc. Chỉ hiển thị trên trang tour khi đã bao gồm lưu trú."
              error={localAccChoiceError || err("accommodationIncluded")}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[
                  { key: true, label: "Đã bao gồm lưu trú", desc: "Hiển thị mục Lưu trú riêng trên trang chi tiết tour", Icon: BedDouble },
                  { key: false, label: "Không bao gồm (khách tự túc)", desc: "Ẩn mục Lưu trú trên trang chi tiết tour", Icon: Ban },
                ].map(({ key, label, desc, Icon }) => {
                  const active = form.accommodationIncluded === key;
                  return (
                    <button
                      key={String(key)}
                      type="button"
                      disabled={readOnly}
                      onClick={() => update({ accommodationIncluded: key, ...(key ? {} : { accommodation: "" }) }, ["accommodationIncluded"])}
                      className={`p-2.5 rounded-xl border text-left flex items-start gap-2 cursor-pointer disabled:cursor-default transition active:scale-[0.99] ${
                        active
                          ? "border-emerald-600 bg-white ring-2 ring-emerald-600/15"
                          : "border-slate-200 bg-white/80 hover:bg-white"
                      }`}
                    >
                      <Icon size={16} className={active ? "text-emerald-700 mt-0.5 shrink-0" : "text-slate-400 mt-0.5 shrink-0"} />
                      <span>
                        <span className="block text-xs font-bold text-slate-800">{label}</span>
                        <span className="block text-[11px] text-slate-500 mt-0.5 leading-snug">{desc}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </Field>

            {form.accommodationIncluded === true && (
              <Field label="Loại hình lưu trú" required error={localAccTypeError || err("accommodation")}>
                <Select
                  value={ACC_OPTIONS.includes(form.accommodation) ? form.accommodation : ""}
                  disabled={readOnly}
                  error={localAccTypeError || err("accommodation")}
                  onBlur={() => markTouched("accommodation")}
                  onChange={(e) => update({ accommodation: e.target.value }, ["accommodation"])}
                >
                  <option value="">— Chọn loại khách sạn / lưu trú —</option>
                  {ACC_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field
            label="Khu vực"
            required
            error={err("regionId")}
            hint={regions.length === 0 ? "Admin chưa tạo khu vực nào." : null}
          >
            <Select
              value={form.regionId}
              disabled={readOnly}
              onBlur={() => markTouched("regionId")}
              onChange={(e) => update({ regionId: e.target.value }, ["regionId"])}
              error={err("regionId")}
            >
              <option value="">— Chọn khu vực —</option>
              {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
          </Field>
          <Field
            label="Chủ đề"
            required
            error={err("themeId")}
            hint={themes.length === 0 ? "Admin chưa tạo chủ đề nào." : null}
          >
            <Select
              value={form.themeId}
              disabled={readOnly}
              onBlur={() => markTouched("themeId")}
              onChange={(e) => update({ themeId: e.target.value }, ["themeId"])}
              error={err("themeId")}
            >
              <option value="">— Chọn chủ đề —</option>
              {themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </Select>
          </Field>
        </div>
      </SectionCard>

      {/* 2. Nội dung giới thiệu */}
      <SectionCard
        Icon={FileText}
        title="Nội dung giới thiệu"
        subtitle="Giúp du khách hình dung nhanh trải nghiệm văn hóa đặc sắc của chuyến đi."
        reviewField="description"
        reviewNotes={descNotes}
        reviewEdited={descEdited}
      >
        <Field
          label="Mô tả tour"
          required
          hint={`Tối thiểu ${LIMITS.DESCRIPTION_MIN} ký tự. Câu đầu tiên hiển thị trên thẻ tour ở trang tìm kiếm.`}
          error={localDescError || err("description")}
        >
          <TextArea
            rows={5}
            value={form.description}
            limit={LIMITS.TEXT.DESCRIPTION}
            disabled={readOnly}
            placeholder="Theo chân nghệ nhân làng mộc Kim Bồng tự tay đục hoa văn gỗ…"
            onBlur={() => markTouched("description")}
            onChange={(e) => update({ description: e.target.value })}
            error={localDescError || err("description")}
          />
        </Field>

        <Field label={`Điểm nổi bật (${LIMITS.HIGHLIGHTS_MIN}–${LIMITS.HIGHLIGHTS_MAX} ý)`} required error={err("highlights")}>
          <div className="space-y-2">
            {form.highlights.map((h, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="w-5 text-xs font-bold text-slate-400 text-right">{i + 1}.</span>
                <TextInput
                  value={h}
                  limit={LIMITS.TEXT.HIGHLIGHT}
                  wrapperClassName="flex-1"
                  disabled={readOnly}
                  placeholder={`Điểm nổi bật ${i + 1}…`}
                  onBlur={() => markTouched("highlights")}
                  onChange={(e) => update({ highlights: form.highlights.map((x, j) => (j === i ? e.target.value : x)) })}
                />
                {!readOnly && form.highlights.length > 1 && (
                  <button
                    type="button"
                    title="Xóa ý này"
                    onClick={() => update({ highlights: form.highlights.filter((_, j) => j !== i) }, ["highlights"])}
                    className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            ))}
            {!readOnly && form.highlights.length < LIMITS.HIGHLIGHTS_MAX && (
              <button
                type="button"
                onClick={() => update({ highlights: [...form.highlights, ""] })}
                className="ml-7 inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
              >
                <Plus size={14} /> Thêm điểm nổi bật
              </button>
            )}
          </div>
        </Field>
      </SectionCard>

      {/* 3. Hình ảnh tour */}
      <SectionCard
        Icon={ImageIcon}
        title="Hình ảnh tour"
        subtitle="Ưu tiên ảnh thật do đối tác chụp, rõ con người và hoạt động trải nghiệm."
        reviewField="images"
        reviewNotes={imageNotes}
        reviewEdited={imageEdited}
      >
        <div className="grid gap-5 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
          <Field
            required
            label="Ảnh bìa (1 ảnh)"
            hint="Hiển thị trên thẻ tour và đầu trang chi tiết. Nên chọn ảnh ngang, rõ chủ thể."
            error={err("coverImageUrl")}
          >
            <SingleImage
              value={form.coverImageUrl}
              disabled={readOnly}
              label="Tải ảnh bìa"
              onChange={(coverImageUrl) => update({ coverImageUrl }, ["coverImageUrl"])}
            />
          </Field>
          <Field
            required
            label={`Ảnh tour (${LIMITS.IMAGES_MIN}–${LIMITS.IMAGES_MAX} ảnh, khác ảnh bìa)`}
            hint="Ảnh đối tác có quyền sử dụng, tập trung vào con người và hoạt động trải nghiệm."
            error={err("images")}
          >
            <ImageGallery
              value={form.images}
              disabled={readOnly}
              min={LIMITS.IMAGES_MIN}
              max={LIMITS.IMAGES_MAX}
              onChange={(images) => update({ images }, ["images"])}
            />
          </Field>
        </div>
      </SectionCard>

      {/* 4. Những thông tin cần lưu ý (Thu gọn mặc định để giảm độ dài cuộn) */}
      <section
        data-review-field="notices"
        className={`rounded-2xl border overflow-hidden transition-colors ${
          noticesNotes.length > 0
            ? noticesEdited
              ? "border-emerald-400 bg-emerald-50/50 ring-1 ring-emerald-200"
              : "border-rose-400 bg-rose-50/50 ring-1 ring-rose-200"
            : "border-slate-200/90 bg-white"
        }`}
      >
        <button
          type="button"
          onClick={() => setNoticesOpenManual((prev) => !(prev ?? noticesOpen))}
          aria-expanded={noticesOpen}
          className="w-full px-4 sm:px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 transition cursor-pointer"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <span className={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl ${
              noticesNotes.length > 0
                ? noticesEdited
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-rose-100 text-rose-700"
                : "bg-slate-100 text-slate-600"
            }`}>
              <Info size={16} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">Những thông tin cần lưu ý</h3>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                  Đã điền {filledNoticesCount}/{NOTICE_SECTIONS.length}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Giá bao gồm / không bao gồm, bất khả kháng, hoàn tiền, liên hệ. Khách bấm từng mục để đọc.
              </p>
            </div>
          </div>
          <ChevronDown size={18} className={`shrink-0 text-slate-400 transition-transform duration-200 ${noticesOpen ? "rotate-180" : ""}`} />
        </button>

        {noticesNotes.length > 0 && (
          <div className="px-4 sm:px-5 pb-3">
            <RevisionNoteBanner notes={noticesNotes} edited={noticesEdited} />
          </div>
        )}

        {noticesOpen && (
          <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-slate-100 space-y-4">
            {NOTICE_SECTIONS.map((s) => (
              <Field key={s.key} label={s.label}>
                <TextArea
                  rows={3}
                  limit={s.max}
                  value={form[s.key]}
                  disabled={readOnly}
                  onChange={(e) => update({ [s.key]: e.target.value })}
                />
              </Field>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
