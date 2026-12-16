"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, AlertTriangle, UserPlus, UserCog, Send, X, CheckCircle2, Trash2, Ban } from "lucide-react";
import { touristService } from "../services/touristService";
import BankCombobox from "@/components/ui/BankCombobox";
import PassengerChangeRefundPolicy from "@/features/booking/components/PassengerChangeRefundPolicy";
import { ageAt, dateTime, todayIso, vnd } from "../utils";
import { useGuestTypes } from "@/lib/guestTypes";
import { useT } from "@/i18n";

const GENDER_CODES = ["MALE", "FEMALE", "OTHER"];

/** Trạng thái lời mời tham gia nhóm (enum `InvitationStatus` ở backend). */
const INVITATION_STATUS = {
  PENDING: { cls: "bg-amber-50 text-amber-700 border-amber-200" },
  ACCEPTED: { cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  EXPIRED: { cls: "bg-slate-100 text-slate-600 border-slate-200" },
  REVOKED: { cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

/** Trạng thái yêu cầu đổi hành khách (enum `PassengerChangeStatus` ở backend). */
const CHANGE_STATUS = {
  PENDING: { cls: "bg-amber-50 text-amber-700 border-amber-200" },
  APPROVED: { cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  REJECTED: { cls: "bg-rose-50 text-rose-700 border-rose-200" },
  CANCELLED: { cls: "bg-slate-100 text-slate-600 border-slate-200" },
};

const input = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20";

/** Bản nháp hành khách MỚI — `guestType` rỗng nghĩa là chưa chọn loại khách. */
const EMPTY_ITEM = { fullName: "", birthDate: "", gender: "MALE", email: "", identityNumber: "", guestType: "" };
const IDENTITY_REQUIRED_MIN_AGE = 14;
const IDENTITY_REGEX = /^(\d{12}|(?=.*[A-Z])[A-Z0-9]{6,20})$/;
const normalizeIdentity = (v) => String(v || "").replace(/\s+/g, "").toUpperCase();

/**
 * Khối quản lý nhóm hành khách trong chi tiết đơn:
 *  • Mời hành khách người lớn tham gia (người đặt là người mời)
 *  • Gửi yêu cầu thay đổi thông tin hành khách — theo LÔ (1..N người/lần)
 *
 * ⚠️ Backend chỉ cho NGƯỜI ĐẶT gửi lời mời / yêu cầu thay đổi ⇒ các nút chỉ hiện khi
 * `isOwner` (đơn do chính người xem đặt).
 */
export default function PassengerGroupPanel({ booking, isOwner, hasOpenRefund = false }) {
  const t = useT();
  /** Loại khách + khoảng tuổi (Admin cấu hình ở /admin/guest-types). */
  const guestTypes = useGuestTypes();
  const [passengers, setPassengers] = useState(booking?.passengers || []);
  const [changes, setChanges] = useState([]);
  const [invitingId, setInvitingId] = useState(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  /** Hành khách đang được chọn để đổi (lô). */
  const [selected, setSelected] = useState([]);
  /** Dữ liệu hành khách mới, theo id hành khách cũ. */
  const [items, setItems] = useState({});
  const [reason, setReason] = useState("");
  const [bank, setBank] = useState({ bankAccountNumber: "", bankAccountName: "", bankName: "" });
  /**
   * Bảng giá CỦA CHÍNH TOUR này (theo loại khách) — để hiện giá trong dropdown
   * chọn loại hành khách mới (người đặt cần biết giá trước khi gửi yêu cầu).
   */
  const [tourPrices, setTourPrices] = useState([]);

  const active = useCallback(() => (passengers || []).filter((p) => p.status !== "REVOKED" && p.status !== "REPLACED"), [passengers]);

  useEffect(() => {
    if (!booking?.id) return;
    let alive = true;
    touristService.bookingPassengers(booking.id)
      .then((list) => alive && setPassengers(list || []))
      .catch(() => {});
    touristService.bookingChangeRequests(booking.id)
      .then((list) => alive && setChanges(list || []))
      .catch(() => {});
    // Bảng giá của tour ⇒ hiện giá theo loại khách trong dropdown chọn loại khách mới.
    if (booking?.tourId) {
      touristService.tourDetail(booking.tourId)
        .then((detail) => alive && setTourPrices(Array.isArray(detail?.prices) ? detail.prices : []))
        .catch(() => {});
    }
    return () => { alive = false; };
  }, [booking?.id, booking?.tourId]);

  const invite = async (passenger) => {
    setBusy(`invite-${passenger.id}`); setError("");
    try {
      await touristService.invitePassenger(booking.id, passenger.id, email.trim() || null);
      setInvitingId(null); setEmail("");
      setNotice(t("checkout.group.inviteSent", { name: passenger.fullName }));
      const list = await touristService.bookingPassengers(booking.id);
      setPassengers(list || []);
    } catch (err) {
      setError(err?.message || t("checkout.group.inviteFailed"));
    } finally {
      setBusy("");
    }
  };

  /** Bật/tắt chọn hành khách vào lô đổi. */
  const toggleSelect = (id) => {
    setError("");
    setSelected((prev) => {
      if (prev.includes(id)) {
        const next = prev.filter((x) => x !== id);
        setItems((m) => { const c = { ...m }; delete c[id]; return c; });
        return next;
      }
      setItems((m) => ({ ...m, [id]: { ...EMPTY_ITEM } }));
      return [...prev, id];
    });
  };

  const setItem = (id, patch) => {
    setItems((m) => ({ ...m, [id]: { ...(m[id] || EMPTY_ITEM), ...patch } }));
  };

  /**
   * Ngày sinh có khớp khoảng tuổi của loại khách đã chọn không?
   *
   * Tuổi tính tại NGÀY TRẢI NGHIỆM (giống backend `GuestAgeResolver`) — vì tuổi
   * là mốc quyết định giá vé (trẻ em có thể thành người lớn giữa lúc đặt và lúc đi).
   *
   * @returns {null|{age:number, meta:object}} null = hợp lệ; ngược lại là thông tin lỗi.
   */
  const checkBirthDate = (birthDate, guestType) => {
    const meta = guestTypes.find((g) => g.type === guestType);
    if (!meta || !birthDate) return null;
    const age = ageAt(birthDate, String(booking?.experienceDate || "").slice(0, 10));
    // Ngày sinh không hợp lệ / nằm sau ngày đi tour ⇒ không xác định được tuổi.
    if (age === null || age < 0) return { age: null, meta, invalid: true };
    if (age < meta.min || age > meta.max) return { age, meta };
    return null;
  };

  const resetBatch = () => {
    setSelected([]); setItems({}); setReason("");
    setBank({ bankAccountNumber: "", bankAccountName: "", bankName: "" });
  };

  /**
   * Gửi yêu cầu đổi cả LÔ hành khách.
   *
   * ⚠️ Server luôn tính lại loại khách từ `birthDate` (không tin giá trị client gửi).
   * ⚠️ Server TỪ CHỐI nếu tổng chênh lệch giá > 0 (tăng giá).
   * ⚠️ Nếu tổng chênh lệch giá < 0 ⇒ bắt buộc có số tài khoản + tên chủ tài khoản.
   */
  const submitBatch = async (e) => {
    e.preventDefault();
    if (selected.length === 0) { setError(t("checkout.group.errNoPassengerSelected")); return; }
    const selectedSet = new Set(selected);
    const seenIds = new Set(
      (booking?.passengers || [])
        .filter((p) => p.status !== "REVOKED" && p.status !== "REPLACED" && !selectedSet.has(p.id) && p.identityNumber)
        .map((p) => normalizeIdentity(p.identityNumber))
    );
    const today = todayIso();
    for (const id of selected) {
      const f = items[id] || EMPTY_ITEM;
      if (!f.guestType) { setError(t("checkout.group.errNewGuestType")); return; }
      if (!f.fullName.trim()) { setError(t("checkout.group.errNewName")); return; }
      if (!f.birthDate) { setError(t("checkout.group.errNewBirthDate")); return; }
      if (f.birthDate > today) { setError(t("checkout.group.errNewBirthDateInvalid")); return; }
      const mismatch = checkBirthDate(f.birthDate, f.guestType);
      if (mismatch) {
        setError(mismatch.invalid
          ? t("checkout.group.errNewBirthDateInvalid")
          : t("checkout.group.errNewBirthDateAge", {
            label: mismatch.meta.label,
            ageRange: mismatch.meta.age,
            age: mismatch.age,
          }));
        return;
      }
      // Chỉ người lớn mới cần email và số CCCD / Hộ chiếu:
      // trong nhóm Người lớn, từ đủ 14 tuổi trở lên bắt buộc nhập CCCD; 12–13 tuổi không bắt buộc.
      if (f.guestType === "ADULT") {
        if (!f.email.trim()) {
          setError(t("checkout.group.errNewEmailRequired"));
          return;
        }
        const newAge = ageAt(f.birthDate, booking?.experienceDate);
        const normId = normalizeIdentity(f.identityNumber);
        const idRequired = newAge == null || newAge >= IDENTITY_REQUIRED_MIN_AGE;
        if (!normId && idRequired) {
          setError(t("checkout.group.errNewIdentityRequired"));
          return;
        }
        if (normId && !IDENTITY_REGEX.test(normId)) {
          setError(t("checkout.group.errNewIdentityInvalid"));
          return;
        }
        if (normId && seenIds.has(normId)) {
          setError(`Số CCCD / Hộ chiếu "${normId}" bị trùng trong danh sách hành khách của đơn.`);
          return;
        }
        if (normId) seenIds.add(normId);
      }
    }
    setBusy("change-batch"); setError("");
    try {
      await touristService.requestBatchPassengerChange(booking.id, {
        items: selected.map((id) => ({
          passengerId: id,
          fullName: (items[id]?.fullName || "").trim(),
          birthDate: items[id]?.birthDate,
          gender: items[id]?.gender || "MALE",
          email: items[id]?.guestType === "ADULT" ? ((items[id]?.email || "").trim() || "") : "",
          identityNumber: items[id]?.guestType === "ADULT" ? (normalizeIdentity(items[id]?.identityNumber) || null) : null,
          guestType: items[id]?.guestType,
        })),
        reason: reason.trim() || null,
        bankAccountNumber: bank.bankAccountNumber.trim() || null,
        bankAccountName: bank.bankAccountName.trim() || null,
        bankName: bank.bankName.trim() || null,
      });
      resetBatch();
      setNotice(t("checkout.group.changeSent"));
      const list = await touristService.bookingChangeRequests(booking.id);
      setChanges(list || []);
    } catch (err) {
      setError(err?.message || t("checkout.group.changeFailed"));
    } finally {
      setBusy("");
    }
  };

  /** Khách tự hủy yêu cầu đang chờ. */
  const cancelChange = async (change) => {
    setBusy(`cancel-${change.id}`); setError("");
    try {
      await touristService.cancelPassengerChange(booking.id, change.id);
      setNotice(t("checkout.group.changeCancelled"));
      const list = await touristService.bookingChangeRequests(booking.id);
      setChanges(list || []);
    } catch (err) {
      setError(err?.message || t("checkout.group.changeFailed"));
    } finally {
      setBusy("");
    }
  };

  const rows = active();
  // Chỉ mở gửi lời mời & đổi hành khách khi đơn ĐÃ MUA (CONFIRMED), không dính
  // hoàn hủy tour, và còn TRƯỚC ngày trải nghiệm (đồng bộ với mobile & backend).
  const canModifyBeforeTrip =
    booking?.status === "CONFIRMED" &&
    !hasOpenRefund &&
    Boolean(booking?.experienceDate) &&
    String(booking.experienceDate).slice(0, 10) > todayIso();
  /**
   * Hành khách có thể mời: đơn đã mua trước ngày trải nghiệm, không phải người đặt,
   * là người lớn, và chưa có lời mời đang hiệu lực.
   */
  const canInvite = (p) =>
    isOwner &&
    canModifyBeforeTrip &&
    !p.bookingCustomer &&
    String(p.guestType || "").toUpperCase() === "ADULT" &&
    p.invitationStatus !== "PENDING" &&
    p.invitationStatus !== "ACCEPTED";
  /** Hành khách có thể gửi yêu cầu thay đổi: đơn đã mua trước ngày trải nghiệm, không phải người đặt. */
  const canChange = (p) => isOwner && canModifyBeforeTrip && !p.bookingCustomer;

  const selectedRows = useMemo(
    () => rows.filter((p) => selected.includes(p.id)),
    [rows, selected]
  );

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5" aria-labelledby="group-title">
      <h2 id="group-title" className="flex items-center gap-2 font-extrabold text-slate-900">
        <UserPlus size={17} className="text-teal-700" />{t("checkout.group.title", { count: rows.length })}
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        {isOwner ? t("checkout.group.descOwner") : t("checkout.group.descGuest")}
      </p>

      {notice && (
        <p role="status" className="mt-3 flex items-start gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700">
          <CheckCircle2 size={15} className="mt-0.5 shrink-0" />{notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 flex items-start gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />{error}
        </p>
      )}

      <ul className="mt-4 divide-y divide-slate-100">
        {rows.map((p) => {
          const inv = INVITATION_STATUS[p.invitationStatus];
          const isSelected = selected.includes(p.id);
          return (
            <li key={p.id} className="py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold text-slate-900">
                    {p.fullName}
                    {p.bookingCustomer && (
                      <span className="ml-1 rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-700">{t("checkout.group.bookerBadge")}</span>
                    )}
                    {isSelected && (
                      <span className="ml-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">{t("checkout.group.selectedBadge")}</span>
                    )}
                  </p>
                  <p className="text-xs text-slate-500">
                    {p.guestTypeLabel} · {GENDER_CODES.includes(p.gender) ? t(`checkout.gender.${p.gender}`) : p.gender}
                    {p.ageAtExperience != null ? ` · ${t("checkout.group.yearsOld", { age: p.ageAtExperience })}` : ""}
                    {p.email ? ` · ${p.email}` : ""}
                    {p.identityNumber ? ` · CCCD/HC: ${p.identityNumber}` : ""}
                  </p>
                  {inv && (
                    <span className={`mt-1.5 inline-block rounded-md border px-2 py-0.5 text-[11px] font-bold ${inv.cls}`}>{t(`checkout.invitationStatus.${p.invitationStatus}`)}</span>
                  )}
                </div>
                <span className="shrink-0 tabular-nums text-slate-700">{vnd(p.price)}</span>
              </div>

              {isOwner && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {canInvite(p) && (
                    <button
                      type="button"
                      onClick={() => {
                        setInvitingId(invitingId === p.id ? null : p.id);
                        setEmail("");
                        setError("");
                      }}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:border-teal-300 hover:text-teal-700"
                    >
                      <Send size={13} />{t("checkout.group.inviteBtn")}
                    </button>
                  )}
                  {canChange(p) && (
                    <button
                      type="button"
                      onClick={() => toggleSelect(p.id)}
                      aria-pressed={isSelected}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold ${
                        isSelected
                          ? "border-amber-400 bg-amber-50 text-amber-700"
                          : "border-slate-200 text-slate-600 hover:border-amber-300 hover:text-amber-700"
                      }`}
                    >
                      <UserCog size={13} />{isSelected ? t("checkout.group.unselectBtn") : t("checkout.group.requestChangeBtn")}
                    </button>
                  )}
                </div>
              )}

              {invitingId === p.id && (
                <div className="mt-2.5 rounded-xl border border-teal-200 bg-teal-50/50 p-3">
                  <label htmlFor={`invite-email-${p.id}`} className="mb-1 block text-xs font-bold text-slate-700">
                    {t("checkout.group.inviteEmailLabel")}
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      id={`invite-email-${p.id}`}
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="email@example.com"
                      className={`${input} flex-1 min-w-[180px]`}
                    />
                    <button
                      type="button"
                      onClick={() => invite(p)}
                      disabled={busy === `invite-${p.id}`}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
                    >
                      {busy === `invite-${p.id}` && <Loader2 size={13} className="animate-spin" />}
                      {t("checkout.group.sendInviteBtn")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setInvitingId(null)}
                      aria-label={t("checkout.group.cancel")}
                      className="grid h-8 w-8 cursor-pointer place-items-center rounded-xl border border-slate-200 text-slate-500"
                    >
                      <X size={14} />
                    </button>
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    {t("checkout.group.inviteHint")}
                  </p>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {/* ── Form đổi hành khách theo LÔ ── */}
      {isOwner && selectedRows.length > 0 && (
        <form onSubmit={submitBatch} className="mt-4 space-y-3 rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-extrabold text-slate-900">
              {t("checkout.group.batchTitle", { count: selectedRows.length })}
            </p>
            <button
              type="button"
              onClick={resetBatch}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600"
            >
              <Trash2 size={13} />{t("checkout.group.clearSelection")}
            </button>
          </div>
          <p className="text-[11px] text-slate-600">{t("checkout.group.batchHint")}</p>

          {/* ── Bảng giá CỦA TOUR này theo loại khách (để khách biết giá trước khi gửi) ── */}
          {tourPrices.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <p className="text-[11px] font-bold text-slate-700">{t("checkout.group.tourPricesTitle")}</p>
              <ul className="mt-1.5 grid gap-1 sm:grid-cols-2">
                {tourPrices.map((p) => (
                  <li key={p.guestType} className="flex items-center justify-between gap-2 text-[11.5px]">
                    <span className="min-w-0 truncate text-slate-600">
                      {p.guestTypeLabel || p.label || p.guestType}
                      {p.ageRange ? ` · ${p.ageRange}` : ""}
                    </span>
                    <span className="shrink-0 font-bold tabular-nums text-slate-800">
                      {Number(p.price) > 0 ? vnd(p.price) : t("common.free")}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <ul className="space-y-3">
            {selectedRows.map((p) => {
              const f = items[p.id] || EMPTY_ITEM;
              const isAdult = f.guestType === "ADULT";
              const ageErr = checkBirthDate(f.birthDate, f.guestType);
              return (
                <li key={p.id} className="rounded-xl border border-amber-200 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-800">
                      {t("checkout.group.replacingPassenger", { name: p.fullName })}
                    </p>
                    <button
                      type="button"
                      onClick={() => toggleSelect(p.id)}
                      aria-label={t("checkout.group.removeFromBatch")}
                      className="grid h-7 w-7 cursor-pointer place-items-center rounded-lg border border-slate-200 text-slate-500"
                    >
                      <X size={13} />
                    </button>
                  </div>

                  {/* ── Bước 1: CHỌN LOẠI HÀNH KHÁCH (quyết định có ô email hay không) ── */}
                  <div className="mt-2">
                    <label
                      htmlFor={`change-type-${p.id}`}
                      className="mb-1 block text-[11px] font-bold text-slate-600"
                    >
                      {t("checkout.group.newGuestTypeLabel")}
                    </label>
                    <select
                      id={`change-type-${p.id}`}
                      aria-label={t("checkout.group.newGuestTypeLabel")}
                      value={f.guestType}
                      onChange={(e) => setItem(p.id, { guestType: e.target.value })}
                      className={input}
                    >
                      <option value="">{t("checkout.group.newGuestTypePlaceholder")}</option>
                      {guestTypes.map((g) => {
                        const price = tourPrices.find((p) => p.guestType === g.type);
                        const priceText = !price
                          ? ""
                          : ` · ${Number(price.price) > 0 ? vnd(price.price) : t("common.free")}`;
                        return (
                          <option key={g.type} value={g.type}>
                            {`${g.label} · ${g.age}${priceText}`}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {/* ── Bước 2: form nhập tương ứng với loại khách đã chọn ── */}
                  {f.guestType && (
                    <>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <input
                          aria-label={t("checkout.group.newNameAria")}
                          placeholder={t("checkout.fullName")}
                          maxLength={120}
                          value={f.fullName}
                          onChange={(e) => setItem(p.id, { fullName: e.target.value })}
                          className={input}
                        />
                        <input
                          aria-label={t("checkout.group.newBirthDateAria")}
                          type="date"
                          value={f.birthDate}
                          onChange={(e) => setItem(p.id, { birthDate: e.target.value })}
                          className={`${input} ${ageErr ? "border-rose-400" : ""}`}
                        />
                        <select
                          aria-label={t("checkout.genderLabel")}
                          value={f.gender}
                          onChange={(e) => setItem(p.id, { gender: e.target.value })}
                          className={input}
                        >
                          {GENDER_CODES.map((k) => (
                            <option key={k} value={k}>{t(`checkout.gender.${k}`)}</option>
                          ))}
                        </select>
                        {/* ⚠️ CHỈ người lớn mới có ô email và ô CCCD / Hộ chiếu — trẻ em/trẻ nhỏ/em bé không. */}
                        {isAdult && (
                          <>
                            <input
                              aria-label={t("checkout.group.newEmailAria")}
                              type="email"
                              placeholder={t("checkout.group.newEmailPlaceholder")}
                              value={f.email}
                              onChange={(e) => setItem(p.id, { email: e.target.value })}
                              className={input}
                            />
                            <input
                              aria-label={t("checkout.group.newIdentityAria")}
                              type="text"
                              maxLength={30}
                              placeholder={t("checkout.group.newIdentityPlaceholder")}
                              value={f.identityNumber || ""}
                              onChange={(e) => setItem(p.id, { identityNumber: e.target.value.toUpperCase() })}
                              className={`${input} font-mono uppercase sm:col-span-2`}
                            />
                          </>
                        )}
                      </div>
                      {ageErr && (
                        <p className="mt-1.5 text-[11px] font-semibold text-rose-600">
                          {ageErr.invalid
                            ? t("checkout.group.errNewBirthDateInvalid")
                            : t("checkout.group.errNewBirthDateAge", {
                              label: ageErr.meta.label,
                              ageRange: ageErr.meta.age,
                              age: ageErr.age,
                            })}
                        </p>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>

          <textarea
            aria-label={t("checkout.group.reasonAria")}
            rows={2}
            maxLength={1000}
            placeholder={t("checkout.group.reasonPlaceholder")}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={`${input} resize-none`}
          />

          {/* ── Chính sách hoàn tiền khi đổi hành khách ──
              Đổi sang loại rẻ hơn ⇒ phần chênh lệch được hoàn theo đúng luồng
              hoàn tiền hiện tại (gốc = chênh lệch, mốc = lúc khách gửi yêu cầu). */}
          <PassengerChangeRefundPolicy />

          {/* ⚠️ Thông tin tài khoản ngân hàng — BẮT BUỘC khi lô làm giảm giá
              (phần chênh lệch được hoàn qua RefundRequest). */}
          <fieldset className="rounded-xl border border-slate-200 bg-white p-3">
            <legend className="px-1 text-xs font-bold text-slate-700">
              {t("checkout.group.bankTitle")}
            </legend>
            <p className="mb-2 text-[11px] text-slate-500">{t("checkout.group.bankHint")}</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {/* ⚠️ Thứ tự: Tên ngân hàng (combobox có tìm kiếm) → Số tài khoản → Tên chủ tài khoản. */}
              <BankCombobox
                ariaLabel={t("checkout.group.bankBranchAria")}
                placeholder={t("checkout.group.bankBranchPlaceholder")}
                otherLabel={t("checkout.group.bankOther")}
                emptyText={t("checkout.group.bankNoResult")}
                value={bank.bankName}
                onChange={(v) => setBank((b) => ({ ...b, bankName: v }))}
              />
              <input
                aria-label={t("checkout.group.bankNumberAria")}
                placeholder={t("checkout.group.bankNumberPlaceholder")}
                maxLength={50}
                value={bank.bankAccountNumber}
                onChange={(e) => setBank((b) => ({ ...b, bankAccountNumber: e.target.value }))}
                className={input}
              />
              <input
                aria-label={t("checkout.group.bankNameAria")}
                placeholder={t("checkout.group.bankOwnerPlaceholder")}
                maxLength={150}
                value={bank.bankAccountName}
                onChange={(e) => setBank((b) => ({ ...b, bankAccountName: e.target.value }))}
                className={input}
              />
            </div>
          </fieldset>

          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy === "change-batch"}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-60"
            >
              {busy === "change-batch" && <Loader2 size={13} className="animate-spin" />}
              {t("checkout.group.submitBatchBtn", { count: selectedRows.length })}
            </button>
            <button
              type="button"
              onClick={resetBatch}
              className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600"
            >
              {t("checkout.group.cancel")}
            </button>
          </div>
        </form>
      )}

      {changes.length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-3">
          <h3 className="text-sm font-extrabold text-slate-900">{t("checkout.group.changeHistoryTitle")}</h3>
          <ul className="mt-2 space-y-2">
            {changes.map((c) => {
              const stKey = CHANGE_STATUS[c.status] ? c.status : "PENDING";
              const st = CHANGE_STATUS[stKey];
              const items = Array.isArray(c.items) ? c.items : [];
              return (
                <li key={c.id} className="rounded-xl border border-slate-200 p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-slate-800">
                      {items.length > 1
                        ? t("checkout.group.batchLabel", { count: items.length })
                        : c.passengerName || t("checkout.group.passengerFallback")}
                    </p>
                    <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${st.cls}`}>{t(`checkout.changeStatus.${stKey}`)}</span>
                  </div>

                  {items.length > 1 && (
                    <ul className="mt-1.5 space-y-1">
                      {items.map((it) => (
                        <li key={it.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                          <span className="font-semibold text-slate-700">{it.passengerName || t("checkout.group.passengerFallback")}</span>
                          {it.priceDelta != null && Number(it.priceDelta) !== 0 && (
                            <span className={`tabular-nums font-bold ${Number(it.priceDelta) < 0 ? "text-emerald-600" : "text-amber-600"}`}>
                              {Number(it.priceDelta) < 0 ? "-" : "+"}{vnd(Math.abs(Number(it.priceDelta)))}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {c.reason && <p className="mt-1 text-xs text-slate-600">{t("checkout.group.changeReason", { reason: c.reason })}</p>}
                  {c.priceDelta != null && Number(c.priceDelta) !== 0 && (
                    <p className="mt-1 text-xs text-slate-600">
                      {t("checkout.group.priceDelta")}<b className="tabular-nums">{vnd(c.priceDelta)}</b>
                    </p>
                  )}
                  {/*
                    ⚠️ (WORKFLOW-01) Yêu cầu đổi hành khách ĐÃ ĐƯỢC DUYỆT ≠ đã hoàn tiền.
                    Phần giảm giá tạo yêu cầu hoàn (PENDING_REVIEW) và CHỜ quản trị viên
                    duyệt ở /admin/refunds ⇒ chỉ khi Admin duyệt + xác minh mới là
                    "đã hoàn tiền". Nói rõ để khách không hiểu nhầm.
                  */}
                  {c.status === "APPROVED" && Number(c.priceDelta) < 0 && (
                    <p className="mt-1 text-[11px] font-semibold text-amber-700">
                      {t("checkout.group.refundPendingHint")}
                    </p>
                  )}
                  {Number(c.priceDelta) < 0 && c.bankAccountNumber && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      {t("checkout.group.bankLabel")} <b className="text-slate-700">{c.bankAccountNumber}</b>
                      {c.bankAccountName ? ` — ${c.bankAccountName}` : ""}
                      {c.bankName ? ` (${c.bankName})` : ""}
                    </p>
                  )}
                  <p className="mt-1 text-xs text-slate-400">{t("checkout.group.sentAt", { time: dateTime(c.createdAt) })}</p>

                  {c.status === "PENDING" && isOwner && (
                    <button
                      type="button"
                      onClick={() => cancelChange(c)}
                      disabled={busy === `cancel-${c.id}`}
                      className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-bold text-slate-600 hover:border-rose-300 hover:text-rose-700 disabled:opacity-60"
                    >
                      {busy === `cancel-${c.id}` ? <Loader2 size={12} className="animate-spin" /> : <Ban size={12} />}
                      {t("checkout.group.cancelChangeBtn")}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
