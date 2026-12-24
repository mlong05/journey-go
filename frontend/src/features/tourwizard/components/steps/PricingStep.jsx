"use client";

import React, { useState } from "react";
import { Users, AlertTriangle } from "lucide-react";
import { Field, TextArea, NumberInput, MoneyInput } from "../FormKit";
import { issueFor } from "../../hooks/useTourDraft";
import { GUEST_TYPES, LIMITS } from "../../constants";
import { useGuestTypes } from "@/lib/guestTypes";
import { RevisionNoteBanner, isFieldNotesEdited, notesForField } from "../RevisionHighlight";

/** Tour chưa cấu hình giá: API vẫn trả đủ 4 loại khách với price = null. */
const DEFAULT_COUNTS_SLOT = { ADULT: true, CHILD: true, TODDLER: false, INFANT: false };

const fromTour = (tour) => {
  const configured = (tour.prices || []).some((x) => x.price != null && x.guestType !== "INFANT");
  return {
    prices: GUEST_TYPES.map((g) => {
      const p = (tour.prices || []).find((x) => x.guestType === g.key);
      return {
        guestType: g.key,
        // Lần đầu: gợi ý Em bé 0đ (đối tác đổi được).
        price: p?.price ?? (!configured && g.key === "INFANT" ? 0 : null),
        // Lần đầu (chưa nhập giá nào): Người lớn + Trẻ em mặc định tính slot.
        countsTowardSlot: configured ? !!p?.countsTowardSlot : DEFAULT_COUNTS_SLOT[g.key],
      };
    }),
    maxGuestsPerSlot: tour.maxGuestsPerSlot ?? null,
    cancellationPolicy: tour.cancellationPolicy || "",
  };
};

const POLICY_SAMPLE =
  "Hủy trước 24 giờ hoàn 100%. Hủy trong vòng 24 giờ hoàn 50%. Không đến không hoàn. " +
  "Tour bị hủy do thời tiết hoặc di tích đóng cửa hoàn 100%.";

export default function PricingStep({ tour, issues, showErrors = true, readOnly, isLive, revisionNotes = [], editedNotesMap = {}, onSave }) {
  const guestTypes = useGuestTypes();
  const [form, setForm] = useState(() => fromTour(tour));
  const [touched, setTouched] = useState({});
  const priceNotes = notesForField(revisionNotes, "prices");
  const cancellationNotes = notesForField(revisionNotes, "cancellationPolicy");
  const priceEdited = isFieldNotesEdited(priceNotes, editedNotesMap);
  const cancellationEdited = isFieldNotesEdited(cancellationNotes, editedNotesMap);

  const markTouched = (field) => setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  const shouldShow = (field) => showErrors || Boolean(touched[field]);

  const update = (patch, field = null) => {
    const next = { ...form, ...patch };
    setForm(next);
    if (field) markTouched(field);
    if (!readOnly) onSave(next);
  };
  const setPrice = (key, patch) =>
    update({ prices: form.prices.map((p) => (p.guestType === key ? { ...p, ...patch } : p)) }, `prices.${key}`);

  const err = (field) => (shouldShow(field) ? issueFor(issues, "PRICING", field) : null);
  const slotCount = form.prices.filter((p) => p.countsTowardSlot).length;

  // Cảnh báo mềm (không chặn lưu): giá trẻ em > người lớn hoặc toàn bộ 4 mức giá đều 0đ.
  const adultPrice = form.prices.find((p) => p.guestType === "ADULT")?.price;
  const childPrice = form.prices.find((p) => p.guestType === "CHILD")?.price;
  const toddlerPrice = form.prices.find((p) => p.guestType === "TODDLER")?.price;
  const allZero = form.prices.every((p) => p.price != null && Number(p.price) === 0);
  const higherChildWarning = adultPrice != null && (
    (childPrice != null && Number(childPrice) > Number(adultPrice)) ||
    (toddlerPrice != null && Number(toddlerPrice) > Number(adultPrice))
  );

  return (
    <div className="space-y-6">
      {isLive && (
        <div className="p-3 rounded-xl border border-sky-200 bg-sky-50 text-xs text-sky-800">
          Tour đang bán: đổi giá và số chỗ <b>không cần duyệt lại</b> và không ảnh hưởng booking đã đặt
          (giá được chốt vào booking lúc đặt). Các suất khởi hành đã có khách đặt sẽ giữ nguyên số chỗ.
        </div>
      )}

      <div
        data-review-field="prices"
        className={`space-y-6 rounded-2xl transition-colors ${
          priceNotes.length > 0
            ? priceEdited
              ? "border border-emerald-400 bg-emerald-50/50 p-4 ring-1 ring-emerald-200"
              : "border border-rose-400 bg-rose-50/50 p-4 ring-1 ring-rose-200"
            : ""
        }`}
      >
        <RevisionNoteBanner notes={priceNotes} edited={priceEdited} />
        <section className="space-y-3">
        <h3 className="text-sm font-bold text-slate-900">Bảng giá theo đối tượng (VNĐ)</h3>
        <p className="text-[11px] text-slate-500">
          Loại khách và độ tuổi do nền tảng quy định. Nhập 0đ nếu loại khách đó được miễn phí; tích
          &ldquo;Tính suất&rdquo; nếu loại khách đó chiếm 1 chỗ.
        </p>
        {tour?.tourFormat === "MULTI_DAY" && tour?.durationDays >= 2 && tour?.accommodationIncluded && tour?.accommodation && (
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900">
            <b>Tour nhiều ngày (có lưu trú):</b> Giá vé là <b>giá trọn gói/khách</b> đã bao gồm <b>{tour.accommodation}</b>.
          </div>
        )}
        <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
          <div className="hidden sm:grid grid-cols-12 bg-slate-50 px-3 py-2 text-[11px] font-bold text-slate-500 uppercase tracking-wide">
            <span className="col-span-3">Loại khách</span>
            <span className="col-span-3">Độ tuổi</span>
            <span className="col-span-4">Giá tiền</span>
            <span className="col-span-2 text-center">Tính suất</span>
          </div>
          {guestTypes.map((g) => {
            const p = form.prices.find((x) => x.guestType === g.key);
            const e = err(`prices.${g.key}`);
            return (
              <div key={g.key} className="grid grid-cols-1 sm:grid-cols-12 sm:items-center px-3 py-3 sm:py-2.5 border-t border-slate-100 first:border-t-0 sm:first:border-t gap-2">
                <div className="sm:col-span-3 flex items-baseline justify-between sm:block">
                  <span className="text-sm font-bold text-slate-800">{g.label}</span>
                  <span className="sm:hidden text-xs text-slate-500">{g.age}</span>
                </div>
                <span className="hidden sm:block sm:col-span-3 text-xs text-slate-500">{g.age}</span>
                <div className="sm:col-span-4">
                  <MoneyInput value={p.price} suffix="đ" disabled={readOnly} placeholder="0"
                    error={e} onChange={(v) => setPrice(g.key, { price: v })} />
                  {p.price != null && Number(p.price) === 0 ? (
                    <p className="text-[11px] font-bold text-emerald-700 mt-1">Miễn phí</p>
                  ) : (
                    !readOnly && (
                      <button type="button" onClick={() => setPrice(g.key, { price: 0 })}
                        className="mt-1.5 inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 active:scale-[0.97] cursor-pointer">
                        Đặt miễn phí
                      </button>
                    )
                  )}
                  {e && <p className="text-[11px] font-bold text-rose-600 mt-1">{e}</p>}
                </div>
                <label className="sm:col-span-2 flex items-center sm:justify-center gap-2 cursor-pointer">
                  <input type="checkbox" className="w-4 h-4 accent-emerald-600 cursor-pointer" disabled={readOnly}
                    checked={!!p.countsTowardSlot} onChange={(ev) => setPrice(g.key, { countsTowardSlot: ev.target.checked })} />
                  <span className="sm:hidden text-xs font-semibold text-slate-600">Tính suất</span>
                </label>
              </div>
            );
          })}
        </div>
        {(slotCount === 0 || err("prices.countsTowardSlot")) && (
          <p className="text-[11px] font-bold text-rose-600">Cần ít nhất 1 loại khách tính suất.</p>
        )}
        {(higherChildWarning || allZero) && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-600" />
            <div className="space-y-0.5">
              {higherChildWarning && <p><b>Lưu ý giá vé:</b> Giá Trẻ em / Trẻ nhỏ đang cao hơn giá Người lớn. Vui lòng kiểm tra lại nếu không có chủ ý.</p>}
              {allZero && <p><b>Lưu ý tour miễn phí:</b> Tất cả các loại khách đều đang đặt 0đ.</p>}
            </div>
          </div>
        )}
      </section>

      <Field label="Số chỗ tối đa mà địa điểm đó có thể cung cấp trong ngày khởi hành" required error={err("maxGuestsPerSlot")}
        hint={`Từ 1 đến ${LIMITS.MAX_GUESTS_MAX} chỗ. Mỗi ngày khởi hành có quỹ chỗ riêng; chỉ những loại khách được chọn Tính suất mới trừ vào quỹ chỗ. Sức chứa tối đa của điểm đến trong ngày diễn ra tour.`}>
        <div className="max-w-[200px]">
          <NumberInput value={form.maxGuestsPerSlot} min={1} max={LIMITS.MAX_GUESTS_MAX} suffix="chỗ" disabled={readOnly}
            error={err("maxGuestsPerSlot")} onBlur={() => markTouched("maxGuestsPerSlot")} onChange={(v) => update({ maxGuestsPerSlot: v }, "maxGuestsPerSlot")} />
        </div>
      </Field>
      </div>

      <div
        data-review-field="cancellationPolicy"
        className={`rounded-2xl transition-colors ${
          cancellationNotes.length > 0
            ? cancellationEdited
              ? "border border-emerald-400 bg-emerald-50/50 p-4 ring-1 ring-emerald-200 space-y-3"
              : "border border-rose-400 bg-rose-50/50 p-4 ring-1 ring-rose-200 space-y-3"
            : ""
        }`}
      >
        <RevisionNoteBanner notes={cancellationNotes} edited={cancellationEdited} />
        <Field label="Chính sách hủy" required error={err("cancellationPolicy")}>
          <TextArea rows={4} value={form.cancellationPolicy} limit={LIMITS.TEXT.CANCELLATION} disabled={readOnly} placeholder={POLICY_SAMPLE}
            error={err("cancellationPolicy")} onBlur={() => markTouched("cancellationPolicy")} onChange={(e) => update({ cancellationPolicy: e.target.value }, "cancellationPolicy")} />
          {!readOnly && !form.cancellationPolicy && (
            <button type="button" onClick={() => update({ cancellationPolicy: POLICY_SAMPLE })}
              className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 transition hover:bg-emerald-100 active:scale-[0.97] cursor-pointer">
              <Users size={12} /> Dùng mẫu gợi ý
            </button>
          )}
        </Field>
      </div>
    </div>
  );
}
