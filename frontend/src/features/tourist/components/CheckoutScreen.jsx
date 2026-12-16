"use client";
/* eslint-disable @next/next/no-img-element -- ảnh tour đến từ nhiều nguồn (Cloudinary, Wikimedia) do đối tác nhập */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft, ArrowRight, CalendarDays, Loader2, AlertTriangle, Lock, UsersRound, Timer, CreditCard, CheckCircle2, Ticket, Check, X, ChevronRight, Download, Upload, FileSpreadsheet, RotateCcw,
} from "lucide-react";
import { ROUTES } from "@/constants/routes";
import TouristShell from "./TouristShell";
import Breadcrumbs from "./Breadcrumbs";
import RequireTourist from "./RequireTourist";
import { touristService } from "../services/touristService";
import { useTouristSession } from "../hooks/useTouristSession";
import { usePurchasedBooking } from "../hooks/usePurchasedBooking";
import { notifyPaymentCompleted, PaymentCountdown, usePendingBooking } from "./PendingBooking";
import { GUEST_TYPES, ageAt, durationLabel, longDate, todayIso, tomorrowIso, vnd } from "../utils";
import {
  downloadPassengerTemplate,
  formatGuestBreakdown,
  parseAndValidatePassengerExcel,
} from "../utils/passengerExcel";
import { LimitedField } from "@/components/ui/LimitedField";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useGuestTypes } from "@/lib/guestTypes";
import { getLocale, translate, useI18n } from "@/i18n";

const GENDER_CODES = ["MALE", "FEMALE", "OTHER"];
/** Giới tính mặc định khi tạo hành khách — luôn là "Nam" (MALE). */
const DEFAULT_GENDER = "MALE";
const IDENTITY_REQUIRED_MIN_AGE = 14;
const IDENTITY_REGEX = /^(\d{12}|(?=.*[A-Z])[A-Z0-9]{6,20})$/;
const normalizeIdentity = (v) => String(v || "").replace(/\s+/g, "").toUpperCase();
const input = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 aria-[invalid=true]:border-rose-400";
const lockedInput = "w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2.5 text-sm text-slate-600 cursor-not-allowed outline-none";

function buildPassengers(params, user, draftKey) {
  const list = [];
  GUEST_TYPES.forEach(({ type }) => {
    const n = Math.max(0, Math.min(200, Number(params.get(type.toLowerCase()) || 0)));
    for (let i = 0; i < n; i++) list.push({ guestType: type, fullName: "", birthDate: "", gender: DEFAULT_GENDER, email: "", identityNumber: "" });
  });
  // Khôi phục bản nháp (nếu cùng tour & ngày và khớp loại hành khách) để quay lại trang tour không mất dữ liệu.
  if (draftKey && typeof window !== "undefined") {
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(draftKey) || "null");
      if (saved && Array.isArray(saved.passengers)) {
        const buckets = {};
        saved.passengers.forEach((p) => {
          if (!p?.guestType) return;
          (buckets[p.guestType] ||= []).push(p);
        });
        list.forEach((p) => {
          const prev = buckets[p.guestType]?.shift();
          if (prev) {
            p.fullName = prev.fullName || "";
            p.birthDate = prev.birthDate || "";
            p.gender = prev.gender || DEFAULT_GENDER;
            p.email = prev.email || "";
            p.identityNumber = prev.identityNumber || "";
          }
        });
      }
    } catch {
      // sessionStorage lỗi — bỏ qua
    }
  }
  // Người đặt là người lớn đầu tiên, điền sẵn từ tài khoản.
  const booker = list.find((p) => p.guestType === "ADULT");
  if (booker) {
    if (!booker.fullName) booker.fullName = user?.fullName || "";
    booker.email = user?.email || booker.email || "";
    booker.isBooker = true;
  }
  return list;
}

/** Dịch chuỗi yyyy-MM-dd thêm [years] năm và [days] ngày (kẹp năm nhuận 29/02 về 28/02 khớp Java LocalDate.minusYears). */
function shiftIsoDate(iso, years, days = 0) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const targetYear = y + years;
  const maxDayInMonth = new Date(targetYear, m, 0).getDate();
  const clampedDay = Math.min(d, maxDayInMonth);
  const dt = new Date(targetYear, m - 1, clampedDay + days);
  const pad = (n) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

/**
 * Khoảng ngày sinh hợp lệ [min, max] theo ngày đi tour và nhóm tuổi (VD: Người lớn ≥ 12 tuổi).
 * Luôn chặn ngày trong tương lai (> hôm nay).
 */
function birthDateBounds(experienceDate, meta) {
  const today = todayIso();
  const ref = /^\d{4}-\d{2}-\d{2}$/.test(experienceDate || "") ? experienceDate : today;
  const minAge = Number(meta?.min || 0);
  const maxAge = Math.min(Number(meta?.max ?? 120), 120);
  const rawMax = shiftIsoDate(ref, -minAge);
  const max = rawMax && rawMax < today ? rawMax : today;
  const min = shiftIsoDate(ref, -(maxAge + 1), 1);
  return { min, max };
}

function formatDateVn(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Tạo thông báo lỗi độ tuổi chi tiết khi tuổi tại NGÀY KHỞI HÀNH không khớp loại vé đã chọn.
 *
 * Đặc biệt phát hiện các trường hợp qua sinh nhật giữa ngày đặt và ngày đi tour
 * (VD: hôm nay 11 tuổi — Trẻ em, nhưng đến ngày đi tròn 12 tuổi — Người lớn;
 * hoặc Em bé 1→2 tuổi, Trẻ nhỏ 4→5 tuổi…) và nêu rõ chênh lệch giá vé nếu có.
 */
function buildAgeMismatchMessage({ birthDate, selectedMeta, date, today, guestTypes, prices, t }) {
  const ageOnTour = ageAt(birthDate, date);
  const ageToday = ageAt(birthDate, today);
  const actualMeta = guestTypes.find((g) => ageOnTour >= g.min && ageOnTour <= g.max);
  const dateVn = formatDateVn(date);

  const selectedPriceRow = Array.isArray(prices) ? prices.find((x) => x.guestType === selectedMeta.type) : null;
  const actualPriceRow = actualMeta && Array.isArray(prices) ? prices.find((x) => x.guestType === actualMeta.type) : null;
  const priceHint =
    actualPriceRow?.price != null && selectedPriceRow?.price != null && Number(actualPriceRow.price) !== Number(selectedPriceRow.price)
      ? ` (giá ${vnd(actualPriceRow.price)} thay vì ${vnd(selectedPriceRow.price)})`
      : "";

  // Trường hợp hành khách hiện tại đúng tuổi loại vé đã chọn, nhưng qua sinh nhật trước ngày đi tour
  if (
    actualMeta &&
    ageToday !== null &&
    ageToday >= selectedMeta.min &&
    ageToday <= selectedMeta.max &&
    ageOnTour > selectedMeta.max
  ) {
    return `Hành khách hiện ${ageToday} tuổi (${selectedMeta.label}), nhưng đến ngày đi ${dateVn} sẽ qua sinh nhật và tròn ${ageOnTour} tuổi — thuộc loại vé ${actualMeta.label} (${actualMeta.age})${priceHint}. Vui lòng quay lại trang tour chọn đúng loại vé ${actualMeta.label}.`;
  }

  if (actualMeta && actualMeta.type !== selectedMeta.type) {
    return `Vào ngày khởi hành ${dateVn}, hành khách ${ageOnTour} tuổi — thuộc loại vé ${actualMeta.label} (${actualMeta.age})${priceHint}, không khớp vé ${selectedMeta.label} (${selectedMeta.age}) đã chọn. Vui lòng kiểm tra lại ngày sinh hoặc đổi loại vé.`;
  }

  return t("checkout.errBirthDateAge", { label: selectedMeta.label, ageRange: selectedMeta.age, age: ageOnTour });
}

function validate(passengers, date, guestTypes, t, prices) {
  const today = todayIso();
  const errors = passengers.map(() => ({}));
  const seen = new Map();
  const seenIds = new Map();
  passengers.forEach((p, i) => {
    const e = errors[i];
    const meta = guestTypes.find((g) => g.type === p.guestType);
    if (!p.fullName.trim()) e.fullName = t("checkout.errFullName");
    if (!p.gender) e.gender = t("checkout.errGender");
    let computedAge = null;
    if (!p.birthDate) e.birthDate = t("checkout.errBirthDate");
    else if (p.birthDate > today) {
      e.birthDate = t("checkout.errBirthDateInvalid");
    } else {
      const age = ageAt(p.birthDate, date);
      computedAge = age;
      if (age === null || age < 0 || age > 120) e.birthDate = t("checkout.errBirthDateInvalid");
      else if (age < meta.min || age > meta.max) {
        e.birthDate = buildAgeMismatchMessage({
          birthDate: p.birthDate,
          selectedMeta: meta,
          date,
          today,
          guestTypes,
          prices,
          t,
        });
        e.birthDateMismatch = true;
      }
    }
    // Chỉ Người lớn mới có trường Email & Số CCCD / Hộ chiếu; trẻ em/trẻ nhỏ/em bé bỏ qua.
    if (p.guestType !== "ADULT") return;
    // Trong nhóm Người lớn: từ đủ 14 tuổi trở lên (tại ngày đi tour) bắt buộc nhập CCCD/Hộ chiếu;
    // từ 12 đến trước 14 tuổi (12–13 tuổi) không bắt buộc, nhưng nếu nhập thì phải đúng định dạng & không trùng.
    const idNum = normalizeIdentity(p.identityNumber);
    const idRequired = computedAge === null || computedAge >= IDENTITY_REQUIRED_MIN_AGE;
    if (!idNum) {
      if (idRequired) e.identityNumber = t("checkout.errIdentityRequired");
    } else if (!IDENTITY_REGEX.test(idNum)) {
      e.identityNumber = t("checkout.errIdentityInvalid");
    } else if (seenIds.has(idNum)) {
      e.identityNumber = t("checkout.errIdentityDuplicate", { index: seenIds.get(idNum) + 1 });
    } else {
      seenIds.set(idNum, i);
    }
    const email = p.email.trim().toLowerCase();
    if (!email) e.email = t("checkout.errEmailRequired");
    else if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) e.email = t("checkout.errEmailInvalid");
    else if (email && seen.has(email)) e.email = t("checkout.errEmailDuplicate", { index: seen.get(email) + 1 });
    if (email) seen.set(email, i);
  });
  return errors;
}

function CheckoutForm({ tourId }) {
  const { t, locale } = useI18n();
  const params = useSearchParams();
  const guestTypes = useGuestTypes();
  const { user } = useTouristSession();
  // Tour đã mua và CÒN HIỆU LỰC ⇒ không thể đặt lại (chặn ngay ở bước nhập hành khách).
  // ⚠️ Đơn `COMPLETED` (tour đã đi xong) KHÔNG chặn ⇒ du khách đặt tiếp được.
  const { booking: purchased, loading: purchasedLoading } = usePurchasedBooking(tourId);
  const rawDate = params.get("date") || "";
  const isValidDateParam = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) && !Number.isNaN(new Date(`${rawDate}T00:00:00`).getTime());
  const date = isValidDateParam ? rawDate : "";
  const isDateInBookableWindow = Boolean(date) && date >= tomorrowIso();
  const draftKey = date && user?.id ? `jg_checkout_draft:${user.id}:${tourId}:${date}` : "";
  const [tour, setTour] = useState(null);
  const [slotInfo, setSlotInfo] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [rawPassengers, setPassengers] = useState(() => buildPassengers(params, user, draftKey));
  // Chỉ khoá cố định email người đặt để giữ liên kết tài khoản; Họ tên cho phép sửa/xoá khớp CCCD/Hộ chiếu.
  // Dùng cờ `fullNameEdited` để chỉ điền mặc định từ `user.fullName` trước khi người dùng tự sửa.
  const passengers = useMemo(
    () => rawPassengers.map((p) => (
      p.isBooker
        ? {
            ...p,
            fullName: p.fullNameEdited ? p.fullName : (p.fullName || user?.fullName || ""),
            email: user?.email?.trim() ? user.email : p.email,
          }
        : p
    )),
    [rawPassengers, user]
  );
  const [note, setNote] = useState(() => {
    if (!draftKey || typeof window === "undefined") return "";
    try {
      return JSON.parse(window.sessionStorage.getItem(draftKey) || "null")?.note || "";
    } catch {
      return "";
    }
  });
  const [passengerModalOpen, setPassengerModalOpen] = useState(false);
  const [modalFocusIdx, setModalFocusIdx] = useState(null);
  const [passengerFilter, setPassengerFilter] = useState("ALL"); // "ALL" | "INCOMPLETE"
  const [modalFilter, setModalFilter] = useState("ALL"); // "ALL" | "INCOMPLETE"
  const [touched, setTouched] = useState(false);
  // Theo dõi từng trường đã rời khỏi (onBlur) dạng `${index}:${field}` để báo lỗi NGAY khi nhập sai.
  const [touchedFields, setTouchedFields] = useState({});
  // Lưu lỗi ngày sinh vừa bị xóa sạch khi người dùng nhập ngày sai (VD: 11/11/1111, 31/02/2000, lệch tuổi)
  // để sau khi xóa trắng ô input vẫn hiển thị đúng thông báo lỗi thay vì chỉ báo "Nhập ngày sinh".
  const [rejectedBirth, setRejectedBirth] = useState({});
  const markFieldTouched = useCallback((idx, field) => {
    const key = `${idx}:${field}`;
    setTouchedFields((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, []);
  const clearRejectedBirth = useCallback((idx) => {
    setRejectedBirth((prev) => {
      if (!prev[idx]) return prev;
      const next = { ...prev };
      delete next[idx];
      return next;
    });
  }, []);
  const excelInputRef = useRef(null);
  const [excelBusy, setExcelBusy] = useState(""); // "" | "template" | "import"
  const [excelFeedback, setExcelFeedback] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pendingActionBusy, setPendingActionBusy] = useState("");
  const [error, setError] = useState("");
  const [pendingBooking, setPendingBooking] = useState(null);
  /** Người dùng đã đọc & đồng ý với quy định mang theo giấy tờ tùy thân khi check-in. */
  const [docsAcknowledged, setDocsAcknowledged] = useState(false);

  // Tự lưu nháp vào sessionStorage để quay lại trang tour đổi số khách không bị mất dữ liệu đã gõ.
  useEffect(() => {
    if (!draftKey || typeof window === "undefined") return;
    try {
      window.sessionStorage.setItem(draftKey, JSON.stringify({ passengers: rawPassengers, note }));
    } catch {
      // Bỏ qua nếu quota đầy / chế độ ẩn danh chặn
    }
  }, [draftKey, rawPassengers, note]);

  // ── Voucher state ────────────────────────────────────────────────────────
  const [voucherInput, setVoucherInput] = useState("");
  const [validatingVoucher, setValidatingVoucher] = useState(false);
  const [voucherResult, setVoucherResult] = useState(null);
  const [voucherError, setVoucherError] = useState("");
  const [myVouchersList, setMyVouchersList] = useState([]);
  const [voucherPickerOpen, setVoucherPickerOpen] = useState(false);
  const [pickingCode, setPickingCode] = useState("");

  // Đơn giữ chỗ từ lần đặt trước (đã thoát / quay lại từ VNPay chưa trả tiền): backend không cho tạo
  // đơn thứ hai cho cùng tour ⇒ mời tiếp tục đơn đó hoặc hủy để đặt lại theo thông tin mới.
  const { pending: heldBooking, reload: reloadHeld, clear: clearHeld } = usePendingBooking(tourId);
  const held = heldBooking && heldBooking.id !== pendingBooking?.id ? heldBooking : null;
  const [heldBusy, setHeldBusy] = useState("");

  const resumeHeld = async () => {
    if (!held) return;
    setHeldBusy("resume");
    setError("");
    try {
      const payment = await touristService.initPayment(held.id);
      if (!payment?.paymentUrl) throw new Error(t("checkout.errNoPaymentUrl"));
      if (draftKey && typeof window !== "undefined") {
        try { window.sessionStorage.removeItem(draftKey); } catch { /* ignore */ }
      }
      window.location.href = payment.paymentUrl;
    } catch (err) {
      setError(err?.message || t("checkout.errOpenPayment"));
      setHeldBusy("");
    }
  };

  const { confirm, confirmDialog } = useConfirm();

  const loadAvailability = useCallback(() => {
    if (!date || typeof touristService.availability !== "function") return;
    Promise.resolve(touristService.availability(tourId))
      .then((dates) => {
        if (!Array.isArray(dates)) return;
        const matched = dates.find((d) => String(d.date).slice(0, 10) === date);
        setSlotInfo(matched || { date, available: false, remaining: 0 });
      })
      .catch(() => {});
  }, [tourId, date]);

  const cancelHeld = async () => {
    if (!held) return;
    const ok = await confirm({
      tone: "danger",
      icon: "reject",
      title: t("checkout.cancelHeldReason"),
      subject: held.bookingCode ? `#${held.bookingCode}` : "",
      confirmLabel: t("common.confirm"),
      cancelLabel: t("common.cancel"),
    });
    if (!ok) return;
    setHeldBusy("cancel");
    setError("");
    try {
      await touristService.cancelBooking(held.id, t("checkout.cancelHeldReason"));
      clearHeld();
      notifyPaymentCompleted();
      loadAvailability();
    } catch (err) {
      setError(err?.message || t("checkout.errCancelHeld"));
      reloadHeld();
    } finally {
      setHeldBusy("");
    }
  };

  useEffect(() => {
    let alive = true;
    touristService.tourDetail(tourId).then((data) => alive && setTour(data))
      .catch((err) => alive && setLoadError(err?.message || translate(getLocale(), "checkout.errLoadTour")));
    if (date && typeof touristService.availability === "function") {
      Promise.resolve(touristService.availability(tourId))
        .then((dates) => {
          if (!alive || !Array.isArray(dates)) return;
          const matched = dates.find((d) => String(d.date).slice(0, 10) === date);
          setSlotInfo(matched || { date, available: false, remaining: 0 });
        })
        .catch(() => {});
    }
    return () => { alive = false; };
  }, [tourId, date]);

  // Tải danh sách voucher khả dụng trong ví của du khách (chỉ gọi 1 lần khi mở trang & lọc bỏ voucher quá hạn).
  useEffect(() => {
    let alive = true;
    const today = todayIso();
    touristService.myVouchers()
      .then((list) => {
        if (!alive) return;
        const available = (list || []).filter((v) => {
          if (v.status !== "AVAILABLE") return false;
          if (v.expiryDate && String(v.expiryDate).slice(0, 10) < today) return false;
          return true;
        });
        setMyVouchersList(available);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  // Phân nhóm voucher: nền tảng (áp dụng mọi tour) vs đối tác phát hành (đồng nhất điều kiện với RewardsScreen).
  const isPartnerVoucher = (v) => v?.voucherScope === "PARTNER" || v?.partnerId != null;
  const matchesTourPartner = (v) => {
    if (!isPartnerVoucher(v)) return true;
    const matchesProfile =
      v.partnerId != null &&
      tour?.providerProfileId != null &&
      Number(tour.providerProfileId) === Number(v.partnerId);
    const matchesUser =
      v.partnerUserId != null &&
      tour?.providerId != null &&
      Number(tour.providerId) === Number(v.partnerUserId);
    return matchesProfile || matchesUser;
  };
  const platformVouchers = myVouchersList.filter((v) => !isPartnerVoucher(v));
  const applicablePartnerVouchers = myVouchersList.filter((v) => isPartnerVoucher(v) && matchesTourPartner(v));
  const otherPartnerVouchers = myVouchersList.filter((v) => isPartnerVoucher(v) && !matchesTourPartner(v));
  const usableVoucherCount = platformVouchers.length + applicablePartnerVouchers.length;

  const priceOf = (type) => {
    const p = tour?.prices?.find((x) => x.guestType === type);
    return Number(p?.price || 0);
  };
  const total = passengers.reduce((s, p) => s + priceOf(p.guestType), 0);

  // Nếu tổng tiền thay đổi so với lúc validate voucher, voucher không còn hiệu lực
  const isVoucherPriceMatched = !voucherResult?.originalPrice || Number(voucherResult.originalPrice) === total;
  const activeVoucher = isVoucherPriceMatched ? voucherResult : null;

  const discountAmount = activeVoucher?.valid && Number(activeVoucher?.discountAmount || 0) > 0
    ? Number(activeVoucher.discountAmount)
    : 0;
  const finalTotal = Math.max(0, total - discountAmount);

  const handleValidateVoucher = async (codeToValidate) => {
    const code = (codeToValidate || voucherInput).trim();
    if (!code) {
      setVoucherError(t("checkout.voucherErrEmpty"));
      setVoucherResult(null);
      return;
    }
    if (total <= 0) {
      setVoucherError(t("checkout.voucherErrNoPassengers"));
      return;
    }
    setValidatingVoucher(true);
    setVoucherError("");
    try {
      const res = await touristService.validateVoucher({
        userVoucherCode: code,
        tourPrice: total,
        // ⚠️ API-01 (1.3.3): truyền `providerProfileId` (provider_profiles.id) —
        // `providerId` là users.id nên KHÔNG dùng để đối chiếu voucher đối tác.
        partnerId: tour?.providerProfileId ?? tour?.providerId,
      });
      if (res?.valid) {
        setVoucherResult(res);
        setVoucherError("");
        setVoucherInput(res.voucherCode || code);
        setVoucherPickerOpen(false);
      } else {
        setVoucherResult(null);
        setVoucherError(res?.errorMessage || t("checkout.voucherErrInvalid"));
      }
    } catch (err) {
      setVoucherResult(null);
      setVoucherError(err?.message || t("checkout.voucherErrCheckFailed"));
    } finally {
      setValidatingVoucher(false);
      setPickingCode("");
    }
  };

  const handleRemoveVoucher = () => {
    setVoucherResult(null);
    setVoucherError("");
    setVoucherInput("");
  };
  const errors = useMemo(
    () => validate(passengers, date, guestTypes, t, tour?.prices),
    [passengers, date, guestTypes, t, tour?.prices],
  );
  const hasErrors = errors.some((e) => Object.keys(e).length);
  const completedCount = errors.filter((e) => Object.keys(e).length === 0).length;
  const requiredSeats = !tour?.prices?.length
    ? passengers.filter((p) => p.guestType !== "INFANT").length
    : passengers.reduce((sum, p) => {
      const priceRow = tour.prices.find((x) => x.guestType === p.guestType);
      return sum + (priceRow?.countsTowardSlot === false ? 0 : 1);
    }, 0);
  const nonSlotCount = !tour?.prices?.length
    ? 0
    : passengers.reduce((sum, p) => {
      const priceRow = tour.prices.find((x) => x.guestType === p.guestType);
      return sum + (priceRow?.countsTowardSlot === false ? 1 : 0);
    }, 0);
  const adultCount = passengers.filter((p) => p.guestType === "ADULT").length;
  const nonSlotExceeded = Boolean(tour?.prices?.length && nonSlotCount > adultCount);
  const capacityExceeded = Boolean(
    slotInfo && (!slotInfo.available || requiredSeats > Number(slotInfo.remaining ?? 0))
  );
  const formLocked = Boolean(pendingBooking);
  const set = (i, patch) => {
    if (formLocked) return;
    setPassengers((list) => list.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  };

  const openPassengerModal = useCallback((focusIdx = 0, { filter = "ALL" } = {}) => {
    setModalFilter(filter);
    setModalFocusIdx(focusIdx);
    setPassengerModalOpen(true);
  }, []);

  const closePassengerModal = useCallback(() => {
    setPassengerModalOpen(false);
    setModalFocusIdx(null);
  }, []);

  // Khoá cuộn nền & hỗ trợ phím Esc khi đang mở modal nhập thông tin hành khách.
  useEffect(() => {
    if (!passengerModalOpen || typeof window === "undefined") return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (ev) => {
      if (ev.key === "Escape") closePassengerModal();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [passengerModalOpen, closePassengerModal]);

  // Khi mở modal từ dòng #k, tự động cuộn mượt bên trong modal đến đúng hành khách #k và focus vào ô cần nhập
  // (chỉ focus khi người dùng chưa chủ động bấm vào một ô nào bên trong modal).
  useEffect(() => {
    if (!passengerModalOpen || modalFocusIdx == null || typeof document === "undefined") return undefined;
    const rafId = window.requestAnimationFrame(() => {
      const block = document.getElementById(`modal-passenger-${modalFocusIdx}`);
      if (!block) return;
      block.scrollIntoView?.({ behavior: "smooth", block: "start" });
      const dialog = block.closest("[role=dialog]");
      if (dialog?.contains(document.activeElement)) return;
      const inputs = Array.from(block.querySelectorAll("input:not([disabled]):not([type=radio])"));
      const targetInput =
        block.querySelector("[aria-invalid=true]") ||
        inputs.find((el) => !el.value) ||
        inputs[0];
      targetInput?.focus?.({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [passengerModalOpen, modalFocusIdx]);

  const handleResetModalPassengers = () => {
    if (formLocked) return;
    setPassengers((list) =>
      list.map((p) => ({
        ...p,
        fullName: p.isBooker ? (user?.fullName || "") : "",
        fullNameEdited: false,
        birthDate: "",
        gender: DEFAULT_GENDER,
        email: p.isBooker && user?.email?.trim() ? user.email : "",
        identityNumber: "",
      })),
    );
    setTouchedFields({});
    setRejectedBirth({});
    setExcelFeedback(null);
  };

  const handleDownloadExcelTemplate = async () => {
    if (excelBusy) return;
    setExcelBusy("template");
    setExcelFeedback(null);
    try {
      await downloadPassengerTemplate({
        tourId,
        passengers,
        guestTypes,
        experienceDate: date,
        tourTitle: tour?.title || "",
        bookerEmail: user?.email?.trim() || "",
      });
    } catch {
      setExcelFeedback({
        type: "error",
        title: "Không thể tạo file Excel mẫu.",
        items: ["Vui lòng thử lại sau giây lát."],
      });
    } finally {
      setExcelBusy("");
    }
  };

  const handleImportExcel = async (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file || formLocked) return;
    setExcelBusy("import");
    setExcelFeedback(null);
    try {
      const result = await parseAndValidatePassengerExcel({
        file,
        expectedPassengers: passengers,
        guestTypes,
        experienceDate: date,
        bookerEmail: user?.email?.trim() || "",
      });

      if (!result.ok) {
        setExcelFeedback({
          type: "error",
          title: "Không thể nhập danh sách từ file Excel",
          items: result.blockingErrors,
        });
        return;
      }

      setPassengers(result.passengers);
      setRejectedBirth({});
      // Đánh dấu đã chạm toàn bộ các trường của mọi hành khách vừa nhập (hoặc còn thiếu) để hiện lỗi ngay
      const nextTouched = {};
      result.passengers.forEach((p, idx) => {
        const hasAny = Boolean(p.fullName?.trim() || p.birthDate || p.email?.trim() || p.identityNumber?.trim());
        if (hasAny || result.faultyIndexes.includes(idx)) {
          ["fullName", "birthDate", "gender", "email", "identityNumber"].forEach((f) => {
            nextTouched[`${idx}:${f}`] = true;
          });
        }
      });
      setTouchedFields((prev) => ({ ...prev, ...nextTouched }));

      const combinedIssues = [...result.warnings, ...result.rowErrors];
      if (result.rowErrors.length > 0 || result.warnings.length > 0) {
        if (result.faultyIndexes.length > 0) {
          setPassengerFilter("INCOMPLETE");
        }
        setExcelFeedback({
          type: "warning",
          title:
            result.rowErrors.length > 0
              ? `Đã điền ${result.importedCount}/${result.expectedCount} hành khách — còn ${result.rowErrors.length} lỗi cần kiểm tra`
              : `Đã điền ${result.importedCount}/${result.expectedCount} hành khách từ Excel`,
          items: combinedIssues,
          firstFaultyIdx: result.faultyIndexes[0] ?? null,
        });
      } else {
        setPassengerFilter("ALL");
        setExcelFeedback({
          type: "success",
          title: `Đã nhập thành công ${result.importedCount}/${result.expectedCount} hành khách từ file Excel — toàn bộ thông tin đều hợp lệ.`,
          items: [],
        });
      }
    } catch {
      setExcelFeedback({
        type: "error",
        title: "Không thể xử lý file Excel",
        items: ["Đã xảy ra lỗi không mong muốn khi đọc file. Vui lòng thử lại bằng file mẫu."],
      });
    } finally {
      setExcelBusy("");
    }
  };

  const cancelPendingBooking = async () => {
    if (!pendingBooking) return;
    setPendingActionBusy("cancel");
    setError("");
    try {
      await touristService.cancelBooking(pendingBooking.id, t("checkout.cancelHeldReason"));
      setPendingBooking(null);
      clearHeld();
      notifyPaymentCompleted();
      loadAvailability();
    } catch (err) {
      setError(err?.message || t("checkout.errCancelHeld"));
    } finally {
      setPendingActionBusy("");
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setTouched(true);
    setError("");
    if (purchased) {
      setError(t("checkout.errAlreadyPurchased"));
      return;
    }
    if (held) {
      document.getElementById("held-booking")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (!pendingBooking && capacityExceeded) {
      setError(
        slotInfo?.remaining > 0
          ? `Ngày ${longDate(date, locale)} chỉ còn ${slotInfo.remaining} chỗ (bạn đang chọn ${requiredSeats} chỗ). Vui lòng quay lại trang tour giảm số khách.`
          : `Ngày ${longDate(date, locale)} hiện đã hết chỗ hoặc ngừng nhận đặt.`
      );
      return;
    }
    if (!pendingBooking && nonSlotExceeded) {
      setError(
        `Mỗi Người lớn chỉ được kèm tối đa 1 hành khách không tính suất (bạn đang chọn ${nonSlotCount} khách không tính suất nhưng chỉ có ${adultCount} Người lớn). Vui lòng quay lại trang tour điều chỉnh số khách.`
      );
      return;
    }
    if (!pendingBooking && hasErrors) {
      const firstErrIdx = errors.findIndex((er) => Object.keys(er).length > 0);
      if (firstErrIdx >= 0) {
        openPassengerModal(firstErrIdx, { filter: "ALL" });
      }
      return;
    }
    // Phải xác nhận đã đọc quy định mang theo CCCD/Hộ chiếu/VNeID trước khi thanh toán.
    if (!docsAcknowledged) {
      setError(t("checkout.errDocsAckRequired"));
      document.getElementById("docs-ack")?.focus();
      return;
    }
    setBusy(true);
    try {
      const booking = pendingBooking || await touristService.createBooking({
        tourId: Number(tourId),
        experienceDate: date,
        note: note.trim() || null,
        voucherCode: activeVoucher?.valid ? (activeVoucher.voucherCode || voucherInput.trim()) : null,
        passengers: passengers.map((p) => ({
          fullName: p.fullName.trim(), birthDate: p.birthDate, gender: p.gender,
          email: p.guestType === "ADULT" ? p.email.trim() || null : null,
          guestType: p.guestType,
          identityNumber: p.guestType === "ADULT" ? normalizeIdentity(p.identityNumber) || null : null,
        })),
      });
      setPendingBooking(booking);
      const payment = await touristService.initPayment(booking.id);
      if (!payment?.paymentUrl) throw new Error(t("checkout.errNoPaymentUrl"));
      if (draftKey && typeof window !== "undefined") {
        try { window.sessionStorage.removeItem(draftKey); } catch { /* ignore */ }
      }
      window.location.href = payment.paymentUrl;
    } catch (err) {
      setBusy(false);
      // 409 có thể là "đang có đơn giữ chỗ cho tour này" (đặt ở tab / thiết bị khác) ⇒ hiện khung đơn đó.
      if (err?.status === 409 && !pendingBooking && (await reloadHeld())) {
        document.getElementById("held-booking")?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      setError(err?.message || t("checkout.errCreateBooking"));
    }
  };

  const clearPendingBooking = useCallback(() => setPendingBooking(null), []);
  if (!date || !isDateInBookableWindow || !passengers.length || adultCount < 1) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <AlertTriangle size={32} className="mx-auto text-amber-500" />
        <p className="mt-3 font-bold text-slate-900">
          {!rawDate || !passengers.length
            ? t("checkout.missingParams")
            : !date || !isDateInBookableWindow
              ? "Ngày khởi hành không hợp lệ hoặc phải đặt trước ít nhất 1 ngày."
              : "Đơn đặt tour cần tối thiểu 1 hành khách người lớn."}
        </p>
        <Link href={ROUTES.TOUR_DETAIL(tourId)} className="mt-5 inline-flex rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white">{t("checkout.backToTour")}</Link>
      </div>
    );
  }
  if (loadError) return <p role="alert" className="mx-auto max-w-md px-4 py-20 text-center font-bold text-rose-600">{loadError}</p>;
  if (!tour) return <div className="flex justify-center gap-2 py-24 text-sm text-slate-500"><Loader2 size={18} className="animate-spin" />{t("common.loading")}</div>;

  /*
    ⚠️ TOUR ĐÃ MUA (còn hiệu lực) ⇒ KHÔNG THỂ ĐẶT LẠI.
    Chặn ngay ở bước thanh toán (backend cũng chặn với lỗi 409
    `BOOKING_TOUR_ALREADY_PURCHASED` — frontend chỉ để trải nghiệm tốt hơn).
    ⚠️ Đơn `COMPLETED` (tour đã đi xong) KHÔNG bị chặn ở đây.
  */
  if (purchased) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <CheckCircle2 size={36} className="mx-auto text-emerald-600" />
        <p className="mt-3 text-lg font-extrabold text-slate-900">{t("checkout.purchasedTitle")}</p>
        <p className="mt-2 text-sm text-slate-600">
          {t("checkout.purchasedDescBefore")}<b className="font-mono">{purchased.bookingCode}</b>{t("checkout.purchasedDescMid")}
          <b>{longDate(purchased.experienceDate, locale)}</b>{t("checkout.purchasedDescAfter")}
        </p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <Link href={ROUTES.TRIP_DETAIL(purchased.id)} className="inline-flex items-center justify-center rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-bold text-white">
            {t("checkout.viewMyTrips")}
          </Link>
          <Link href={`${ROUTES.TOUR_DETAIL(tourId)}?bookingId=${purchased.id}`} className="inline-flex items-center justify-center rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700">
            {t("checkout.viewTourDetail")}
          </Link>
        </div>
      </div>
    );
  }
  if (purchasedLoading) {
    return <div className="flex justify-center gap-2 py-24 text-sm text-slate-500"><Loader2 size={18} className="animate-spin" />{t("checkout.checking")}</div>;
  }

  const handleBirthDateChange = (i, e) => {
    if (formLocked) return;
    const el = e.currentTarget;
    const val = e.target.value;
    clearRejectedBirth(i);

    if (!val) {
      set(i, { birthDate: "" });
      return;
    }

    // Chỉ kiểm tra & xóa tự động ngay khi đã nhập đủ năm 4 chữ số (>= 1000),
    // tránh cắt ngang khi trình duyệt đang gõ dở từng chữ số của năm (VD: 2 → 0002 → 0020 → 0200 → 2000).
    const yearMatch = /^(\d{4})-\d{2}-\d{2}$/.exec(val);
    const yearNum = yearMatch ? Number(yearMatch[1]) : 0;
    if (yearNum >= 1000) {
      const today = todayIso();
      const meta = guestTypes.find((g) => g.type === passengers[i]?.guestType);
      const age = ageAt(val, date);
      let immediateErr = "";
      let mismatch = false;

      if (val > today || age === null || age < 0 || age > 120) {
        immediateErr = t("checkout.errBirthDateInvalid");
      } else if (meta && (age < meta.min || age > meta.max)) {
        immediateErr = buildAgeMismatchMessage({
          birthDate: val,
          selectedMeta: meta,
          date,
          today,
          guestTypes,
          prices: tour?.prices,
          t,
        });
        mismatch = true;
      }

      if (immediateErr) {
        if (el) el.value = "";
        set(i, { birthDate: "" });
        markFieldTouched(i, "birthDate");
        setRejectedBirth((prev) => ({ ...prev, [i]: { message: immediateErr, mismatch } }));
        return;
      }
    }

    set(i, { birthDate: val });
  };

  const handleBirthDateBlur = (i, e) => {
    markFieldTouched(i, "birthDate");
    if (formLocked) return;
    const el = e.currentTarget;
    const isBadInput = Boolean(el?.validity?.badInput);
    const currentBirth = passengers[i]?.birthDate || "";
    const currentErr = errors[i]?.birthDate;

    // Dự phòng trên onBlur cho các trường hợp năm < 1000 (VD: 0500) hoặc ngày lịch không tồn tại (31/02/2000 → badInput)
    if (isBadInput || (currentBirth && currentErr)) {
      const message = isBadInput ? t("checkout.errBirthDateInvalid") : currentErr;
      const mismatch = !isBadInput && Boolean(errors[i]?.birthDateMismatch);
      if (el) el.value = "";
      set(i, { birthDate: "" });
      setRejectedBirth((prev) => ({ ...prev, [i]: { message, mismatch } }));
    }
  };

  // Tạo hàm render các ô nhập của 1 hành khách bên trong Modal nhập tập trung (đồng bộ cho mọi số lượng khách).
  const renderPassengerInputs = (p, i) => {
    const meta = guestTypes.find((g) => g.type === p.guestType);
    const rowErrs = errors[i] || {};
    const fieldErr = (f) => ((touched || Boolean(touchedFields[`${i}:${f}`])) ? rowErrs[f] : "");
    const fullNameErr = fieldErr("fullName");
    const rejectedInfo = !p.birthDate ? rejectedBirth[i] : null;
    const birthErr = rejectedInfo?.message
      || ((touched || Boolean(touchedFields[`${i}:birthDate`]) || Boolean(p.birthDate)) ? rowErrs.birthDate : "");
    const birthMismatch = Boolean(rejectedInfo?.mismatch || rowErrs.birthDateMismatch);
    const genderErr = fieldErr("gender");
    const emailErr = fieldErr("email");
    const identityErr = fieldErr("identityNumber");
    const birthRange = birthDateBounds(date, meta);
    const id = (f) => `p${i}-${f}`;
    const lockBookerName = formLocked;
    const lockBookerEmail = formLocked || Boolean(p.isBooker && user?.email?.trim());

    return (
      <>
        {p.isBooker && lockBookerEmail && (
          <p className="mb-3 flex items-center gap-1.5 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">
            <Lock size={12} className="shrink-0 text-slate-400" />
            <span>{t("checkout.bookerLockedNote")}</span>
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor={id("name")} className="mb-1 block text-xs font-bold text-slate-600">{t("checkout.fullName")}</label>
            <LimitedField
              as="input"
              limit={200}
              id={id("name")}
              className={lockBookerName ? lockedInput : input}
              value={p.fullName}
              disabled={lockBookerName}
              readOnly={lockBookerName}
              onChange={(e) => { if (!lockBookerName) set(i, { fullName: e.target.value, fullNameEdited: true }); }}
              onBlur={() => markFieldTouched(i, "fullName")}
              aria-invalid={Boolean(fullNameErr)}
              autoComplete={p.isBooker ? "name" : "off"}
            />
            {fullNameErr && <p className="mt-1 text-xs font-semibold text-rose-600">{fullNameErr}</p>}
          </div>
          <div>
            <label htmlFor={id("birth")} className="mb-1 block text-xs font-bold text-slate-600">{t("checkout.birthDate")}</label>
            <input
              id={id("birth")}
              type="date"
              className={formLocked ? lockedInput : input}
              value={p.birthDate}
              disabled={formLocked}
              min={birthRange.min}
              max={birthRange.max}
              onChange={(e) => handleBirthDateChange(i, e)}
              onBlur={(e) => handleBirthDateBlur(i, e)}
              aria-invalid={Boolean(birthErr)}
            />
            {birthErr && (
              <div className="mt-1 space-y-1">
                <p className="text-xs font-semibold text-rose-600">{birthErr}</p>
                {birthMismatch && (
                  <Link
                    href={ROUTES.TOUR_DETAIL(tourId)}
                    onClick={closePassengerModal}
                    className="inline-block text-xs font-bold text-teal-700 underline underline-offset-2 hover:text-teal-900"
                  >
                    Quay lại trang tour để đổi loại vé →
                  </Link>
                )}
              </div>
            )}
          </div>
          <div>
            <span id={id("gender")} className="mb-1 block text-xs font-bold text-slate-600">{t("checkout.genderLabel")}</span>
            <div
              className="flex gap-2"
              role="radiogroup"
              aria-labelledby={id("gender")}
              aria-invalid={Boolean(genderErr)}
              onBlur={() => markFieldTouched(i, "gender")}
            >
              {GENDER_CODES.map((v) => (
                <label key={v} className={`flex-1 rounded-xl border px-3 py-2.5 text-center text-sm font-semibold ${formLocked ? "cursor-not-allowed opacity-60" : "cursor-pointer"} ${p.gender === v ? "border-teal-700 bg-teal-700 text-white" : "border-slate-200 text-slate-700"}`}>
                  <input type="radio" name={id("gender")} value={v} checked={p.gender === v} disabled={formLocked} onChange={() => { set(i, { gender: v }); markFieldTouched(i, "gender"); }} className="sr-only" />{t(`checkout.gender.${v}`)}
                </label>
              ))}
            </div>
            {genderErr && <p className="mt-1 text-xs font-semibold text-rose-600">{genderErr}</p>}
          </div>
          {p.guestType === "ADULT" && (
            <div className="sm:col-span-1">
              <label htmlFor={id("email")} className="mb-1 block text-xs font-bold text-slate-600">{t("checkout.email")}</label>
              <input
                id={id("email")}
                type="email"
                className={lockBookerEmail ? lockedInput : input}
                value={p.email}
                disabled={lockBookerEmail}
                readOnly={lockBookerEmail}
                onChange={(e) => { if (!lockBookerEmail) set(i, { email: e.target.value }); }}
                onBlur={() => markFieldTouched(i, "email")}
                aria-invalid={Boolean(emailErr)}
                autoComplete={p.isBooker ? "email" : "off"}
              />
              {emailErr && <p className="mt-1 text-xs font-semibold text-rose-600">{emailErr}</p>}
            </div>
          )}
          {p.guestType === "ADULT" && (() => {
            const adultAge = p.birthDate ? ageAt(p.birthDate, date) : null;
            const isAdultUnder14 = adultAge !== null && adultAge >= 12 && adultAge < IDENTITY_REQUIRED_MIN_AGE;
            return (
              <div className="sm:col-span-1">
                <label htmlFor={id("identity")} className="mb-1 block text-xs font-bold text-slate-600">
                  {t("checkout.identityNumber")}
                  {isAdultUnder14 ? (
                    <span className="ml-1 font-normal text-slate-400">({t("checkout.identityOptionalHint")})</span>
                  ) : (
                    <span className="ml-0.5 text-rose-600">*</span>
                  )}
                </label>
                <input
                  id={id("identity")}
                  type="text"
                  maxLength={30}
                  disabled={formLocked}
                  placeholder={t("checkout.identityPlaceholder")}
                  className={`${formLocked ? lockedInput : input} font-mono uppercase`}
                  value={p.identityNumber || ""}
                  onChange={(e) => set(i, { identityNumber: e.target.value.toUpperCase() })}
                  onBlur={() => markFieldTouched(i, "identityNumber")}
                  aria-invalid={Boolean(identityErr)}
                  autoComplete="off"
                />
                {identityErr && <p className="mt-1 text-xs font-semibold text-rose-600">{identityErr}</p>}
              </div>
            );
          })()}
        </div>
      </>
    );
  };

  // Nhóm hành khách theo loại vé (Người lớn, Trẻ em, Trẻ nhỏ, Em bé) kèm số thứ tự từng nhóm.
  const groupedPassengers = (() => {
    const groups = [];
    guestTypes.forEach((meta) => {
      const items = [];
      let numInGroup = 0;
      passengers.forEach((p, idx) => {
        if (p.guestType === meta.type) {
          numInGroup += 1;
          items.push({ passenger: p, index: idx, groupNumber: numInGroup });
        }
      });
      if (items.length > 0) {
        groups.push({ meta, items, birthRange: birthDateBounds(date, meta) });
      }
    });
    return groups;
  })();

  return (
    <form onSubmit={submit} noValidate className="mx-auto max-w-page px-4 py-6 sm:px-6 lg:px-8 lg:pt-0">
      {confirmDialog}
      {/* Breadcrumb cách header ~10px (pt-1) để không bị dính sát mép trên. */}
      <div className="pt-1">
        <Breadcrumbs fallback={ROUTES.TOUR_DETAIL(tourId)} items={[{ label: t("nav.explore"), href: ROUTES.HOME }, { label: tour.title, href: ROUTES.TOUR_DETAIL(tourId) }, { label: t("checkout.passengerInfo") }]} />
      </div>

      {held && (
        <section id="held-booking" role="alert" className="mt-5 rounded-3xl border border-amber-200 bg-amber-50 p-5">
          <p className="flex items-center gap-2 font-extrabold text-amber-900">
            <Timer size={18} />{t("checkout.heldTitleBefore")}<PaymentCountdown deadline={held.paymentDeadline} onExpire={clearHeld} />{t("checkout.heldTitleAfter")}
          </p>
          <p className="mt-1.5 text-sm text-amber-900/80">
            {t("checkout.heldDescBefore")}<b className="font-mono">{held.bookingCode}</b>{t("checkout.heldDescDate")}<b>{longDate(held.experienceDate, locale)}</b> ({vnd(held.totalAmount)}){t("checkout.heldDescAfter")}
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <button type="button" onClick={resumeHeld} disabled={Boolean(heldBusy)}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-orange-700 disabled:opacity-60 cursor-pointer disabled:cursor-wait">
              {heldBusy === "resume" ? <Loader2 size={16} className="animate-spin" /> : <CreditCard size={16} />}{t("checkout.resumeHeld")}
            </button>
            <button type="button" onClick={cancelHeld} disabled={Boolean(heldBusy)}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-5 py-2.5 text-sm font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-60 cursor-pointer disabled:cursor-wait">
              {heldBusy === "cancel" && <Loader2 size={16} className="animate-spin" />}{t("checkout.cancelHeld")}
            </button>
          </div>
        </section>
      )}

      {pendingBooking && (
        <section id="created-pending-booking" role="alert" className="mt-5 rounded-3xl border border-amber-300 bg-amber-50 p-5">
          <p className="flex items-center gap-2 font-extrabold text-amber-900">
            <Timer size={18} />
            Đơn <b className="font-mono">{pendingBooking.bookingCode}</b> đang giữ chỗ
            {pendingBooking.paymentDeadline && (
              <> · còn <PaymentCountdown deadline={pendingBooking.paymentDeadline} onExpire={clearPendingBooking} /></>
            )}
          </p>
          <p className="mt-1.5 text-sm text-amber-900/80">
            Đơn hàng đã được tạo nhưng bước mở cổng thanh toán gặp sự cố. Thông tin bên dưới tạm khóa để tránh lệch dữ liệu — bạn có thể thử thanh toán lại hoặc hủy đơn để chỉnh sửa.
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <button type="submit" disabled={busy || Boolean(pendingActionBusy)}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-orange-700 disabled:opacity-60 cursor-pointer">
              {busy ? <Loader2 size={16} className="animate-spin" /> : <CreditCard size={16} />}{t("checkout.retryPayment")}
            </button>
            <button type="button" onClick={cancelPendingBooking} disabled={busy || Boolean(pendingActionBusy)}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-5 py-2.5 text-sm font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-60 cursor-pointer">
              {pendingActionBusy === "cancel" && <Loader2 size={16} className="animate-spin" />}Hủy đơn để sửa thông tin
            </button>
          </div>
        </section>
      )}

      {!pendingBooking && capacityExceeded && (
        <section role="alert" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <p className="flex items-start gap-2 font-semibold">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-rose-600" />
            <span>
              {slotInfo?.remaining > 0
                ? `Ngày ${longDate(date, locale)} hiện chỉ còn ${slotInfo.remaining} chỗ (bạn đang chọn ${requiredSeats} chỗ). Vui lòng chọn lại số khách phù hợp.`
                : `Ngày ${longDate(date, locale)} hiện đã hết chỗ hoặc ngừng mở bán.`}
            </span>
          </p>
          <Link href={ROUTES.TOUR_DETAIL(tourId)} className="shrink-0 rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white hover:bg-rose-800">
            {t("checkout.backToTour")}
          </Link>
        </section>
      )}

      {!pendingBooking && nonSlotExceeded && (
        <section role="alert" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <p className="flex items-start gap-2 font-semibold">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-rose-600" />
            <span>
              Mỗi Người lớn chỉ được kèm tối đa 1 hành khách không tính suất (bạn đang chọn {nonSlotCount} khách không tính suất nhưng chỉ có {adultCount} Người lớn). Vui lòng quay lại trang tour điều chỉnh số khách.
            </span>
          </p>
          <Link href={ROUTES.TOUR_DETAIL(tourId)} className="shrink-0 rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white hover:bg-rose-800">
            {t("checkout.backToTour")}
          </Link>
        </section>
      )}

      <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(520px,42%)] xl:grid-cols-[minmax(0,1fr)_minmax(640px,44%)]">
        <div className="min-w-0">
          <h1 className="text-[26px] font-extrabold tracking-tight text-slate-900">{t("checkout.passengerInfo")}</h1>
          <p className="mt-1 text-sm text-slate-500">{t("checkout.passengerInfoDesc")}</p>

          {/* Thanh tiến độ & bộ lọc nhanh đồng bộ cho mọi số lượng hành khách (1, 2, 3+ khách). */}
          <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800">
                Đã điền đủ <span className="text-teal-700 tabular-nums">{completedCount}/{passengers.length}</span> hành khách
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPassengerFilter("ALL")}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 font-bold transition ${
                    passengerFilter === "ALL" ? "bg-teal-700 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  Tất cả ({passengers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPassengerFilter("INCOMPLETE")}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 font-bold transition ${
                    passengerFilter === "INCOMPLETE" ? "bg-amber-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  Chưa hoàn tất ({passengers.length - completedCount})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const firstIncomplete = errors.findIndex((er) => Object.keys(er).length > 0);
                    openPassengerModal(firstIncomplete >= 0 ? firstIncomplete : 0, { filter: "ALL" });
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1 font-bold text-teal-800 ring-1 ring-teal-200 hover:bg-teal-100"
                >
                  {passengers.length > 1 ? "Mở form nhập tất cả" : "Mở form nhập"}
                  <ArrowRight size={12} />
                </button>
              </div>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-teal-600 transition-all duration-300"
                style={{ width: `${Math.round((completedCount / passengers.length) * 100)}%` }}
              />
            </div>
          </div>

          {/* Nhập nhanh từ Excel — CHỈ hiện khi đơn có trên 3 hành khách (> 3). */}
          {passengers.length > 3 && (
            <div className="mt-3 rounded-2xl border border-teal-200/80 bg-teal-50/40 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-teal-700/10 text-teal-700">
                    <FileSpreadsheet size={16} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-slate-900">
                      Nhập nhanh danh sách hành khách từ Excel
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                      Đoàn {passengers.length} khách ({formatGuestBreakdown(passengers, guestTypes)}). Tải file mẫu đúng cơ cấu rồi nhập lại để điền tự động.
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={Boolean(excelBusy)}
                    onClick={handleDownloadExcelTemplate}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-teal-300 bg-white px-3 py-1.5 text-xs font-bold text-teal-800 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {excelBusy === "template" ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                    Tải mẫu
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(excelBusy) || formLocked}
                    onClick={() => excelInputRef.current?.click()}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-teal-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {excelBusy === "import" ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                    Nhập Excel
                  </button>
                  <input
                    ref={excelInputRef}
                    type="file"
                    accept=".xlsx,.csv"
                    aria-label="Chọn file Excel danh sách hành khách"
                    className="hidden"
                    disabled={Boolean(excelBusy) || formLocked}
                    onChange={handleImportExcel}
                  />
                </div>
              </div>

              {excelFeedback && (
                <div
                  role={excelFeedback.type === "success" ? "status" : "alert"}
                  className={`mt-3 rounded-xl border px-3 py-2.5 text-xs ${
                    excelFeedback.type === "error"
                      ? "border-rose-200 bg-rose-50 text-rose-800"
                      : excelFeedback.type === "warning"
                        ? "border-amber-200 bg-amber-50 text-amber-900"
                        : "border-emerald-200 bg-emerald-50 text-emerald-800"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="flex items-start gap-1.5 font-bold">
                      {excelFeedback.type === "success" ? (
                        <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" />
                      ) : (
                        <AlertTriangle
                          size={14}
                          className={`mt-0.5 shrink-0 ${excelFeedback.type === "error" ? "text-rose-600" : "text-amber-600"}`}
                        />
                      )}
                      <span>{excelFeedback.title}</span>
                    </p>
                    <button
                      type="button"
                      onClick={() => setExcelFeedback(null)}
                      aria-label="Đóng thông báo nhập Excel"
                      className="shrink-0 cursor-pointer rounded-md p-0.5 opacity-70 hover:opacity-100"
                    >
                      <X size={13} />
                    </button>
                  </div>
                  {excelFeedback.items?.length > 0 && (
                    <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[11.5px] leading-relaxed">
                      {excelFeedback.items.slice(0, 8).map((msg, idx) => (
                        <li key={idx}>{msg}</li>
                      ))}
                      {excelFeedback.items.length > 8 && (
                        <li className="font-semibold">
                          …và {excelFeedback.items.length - 8} lỗi / cảnh báo khác (bấm vào từng dòng hành khách bên dưới để sửa nhanh).
                        </li>
                      )}
                    </ul>
                  )}
                  {excelFeedback.type === "warning" && excelFeedback.firstFaultyIdx != null && (
                    <button
                      type="button"
                      onClick={() => openPassengerModal(excelFeedback.firstFaultyIdx, { filter: "INCOMPLETE" })}
                      className="mt-2 inline-flex cursor-pointer items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700"
                    >
                      Mở form sửa các hành khách chưa hợp lệ
                      <ArrowRight size={12} />
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="mt-4 space-y-3">
            {/* ── Danh sách gọn theo từng nhóm loại khách (đồng bộ cho 1, 2, 3+ khách); bấm vào từng dòng mở Modal nhập tập trung ── */}
            <div className="space-y-4 rounded-3xl border border-slate-200 bg-white p-4 sm:p-5">
              {groupedPassengers.map(({ meta, items }) => {
                const visibleItems = items.filter(({ index }) => {
                  const isComplete = Object.keys(errors[index] || {}).length === 0;
                  return !(passengerFilter === "INCOMPLETE" && isComplete);
                });
                if (!visibleItems.length) return null;
                return (
                  <section key={meta.type} className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <UsersRound size={16} className="shrink-0 text-teal-700" />
                      <h2 className="font-extrabold text-slate-900">{meta.label}</h2>
                      <span className="text-xs text-slate-500">({meta.age})</span>
                    </div>
                    <ul className="space-y-2">
                      {visibleItems.map(({ passenger: p, index: i, groupNumber }) => {
                        const rowErrs = errors[i] || {};
                        const fieldErr = (f) => ((touched || Boolean(touchedFields[`${i}:${f}`])) ? rowErrs[f] : "");
                        const hasVisibleErr = Boolean(
                          fieldErr("fullName")
                          || ((touched || Boolean(touchedFields[`${i}:birthDate`]) || Boolean(p.birthDate)) ? rowErrs.birthDate : "")
                          || fieldErr("gender")
                          || fieldErr("email")
                          || fieldErr("identityNumber"),
                        );
                        const isComplete = Object.keys(rowErrs).length === 0;
                        const summaryParts = [
                          p.fullName.trim(),
                          p.birthDate ? formatDateVn(p.birthDate) : "",
                          p.guestType === "ADULT" ? p.identityNumber : "",
                        ].filter(Boolean);

                        return (
                          <li key={i} className="flex items-center gap-2.5">
                            <span className="w-8 shrink-0 text-xs font-extrabold tabular-nums text-slate-500">
                              #{groupNumber}
                            </span>
                            <button
                              type="button"
                              onClick={() => openPassengerModal(i, { filter: "ALL" })}
                              className={`flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition ${
                                hasVisibleErr
                                  ? "border-rose-300 bg-rose-50/40 hover:border-rose-400"
                                  : isComplete
                                    ? "border-emerald-200 bg-emerald-50/30 hover:border-emerald-300"
                                    : "border-slate-200 bg-white hover:border-teal-300 hover:bg-teal-50/30"
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className={`truncate text-sm font-bold ${p.fullName.trim() ? "text-slate-900" : "text-slate-500"}`}>
                                    {p.fullName.trim() || `${meta.label} ${groupNumber}`}
                                  </span>
                                  {!isComplete && <span className="text-xs font-bold text-rose-500">(*)</span>}
                                  {p.isBooker && (
                                    <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10.5px] font-bold text-orange-700">
                                      {t("checkout.bookerBadge")}
                                    </span>
                                  )}
                                </div>
                                {summaryParts.length > 1 && (
                                  <p className="mt-0.5 truncate text-xs text-slate-500">
                                    {summaryParts.slice(1).join(" · ")}
                                  </p>
                                )}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5 text-xs font-bold">
                                {isComplete ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-700">
                                    <Check size={14} />
                                    Đủ thông tin
                                  </span>
                                ) : hasVisibleErr ? (
                                  <span className="inline-flex items-center gap-1 text-rose-600">
                                    Cần kiểm tra
                                    <ArrowRight size={13} />
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-rose-600">
                                    Nhập thông tin
                                    <ArrowRight size={13} />
                                  </span>
                                )}
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
              {passengerFilter === "INCOMPLETE" && completedCount === passengers.length && (
                <p className="py-4 text-center text-sm font-semibold text-emerald-700">
                  ✓ Tất cả {passengers.length} hành khách đã điền đủ thông tin hợp lệ!
                </p>
              )}
            </div>
          <div className="rounded-3xl border border-slate-200 bg-white p-5">
            <label htmlFor="booking-note" className="mb-1 block text-sm font-bold text-slate-800">{t("checkout.noteLabel")}<span className="font-normal text-slate-400">{t("checkout.optional")}</span></label>
            <LimitedField as="textarea" limit={1000} id="booking-note" rows={3} value={note} disabled={formLocked} onChange={(e) => setNote(e.target.value)} placeholder={t("checkout.notePlaceholder")}
              className={`${formLocked ? lockedInput : input} resize-none`} />
          </div>
          </div>
        </div>

        {/* Ô thông tin thanh toán: sticky dính ngay dưới header dính (navbar h-16 = 4rem),
            cộng thêm 10px khoảng cách ⇒ lg:top-[4.625rem] (4rem + 10px).
            chiều cao ôm sát nội dung (không kéo dài theo viewport) ⇒ không có khoảng
            trống thừa trước nút "Xác nhận và thanh toán".
            `lg:self-start` ⇒ grid không kéo giãn ô, nên nó dính đúng chỗ và hiển thị
            trọn vẹn khi cuộn từ đầu đến cuối trang.
            Khối nội dung cuộn nhỏ bên trong khi màn hình thấp (không cuộn cả trang). */}
        <aside className="lg:sticky lg:top-[4.625rem] lg:self-start">
          <div className="flex flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_10px_30px_rgba(16,32,29,0.08)] lg:max-h-[calc(100vh-5.625rem)]">
            <div className="flex min-h-0 flex-col p-4 sm:p-5 lg:p-6">
              {/* Vùng nội dung cuộn riêng khi màn hình thấp (không cuộn trang). */}
              <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
              <div className="flex gap-4">
                {tour.coverImageUrl && (
                  // Ảnh nhỏ cạnh tiêu đề: gợi nhớ tour mà không chiếm nhiều chiều cao.
                  <img src={tour.coverImageUrl} alt="" className="h-20 w-28 shrink-0 rounded-xl object-cover sm:h-24 sm:w-36" />
                )}
                <div className="min-w-0">
                  <h2 className="font-bold leading-snug text-slate-900">{tour.title}</h2>
                  <p className="mt-1.5 flex items-center gap-1.5 text-sm text-slate-600"><CalendarDays size={14} />{longDate(date, locale)} · {durationLabel(t, tour)}</p>
                </div>
              </div>
              {/* Danh sách vé xếp 2 cột trên màn rộng ⇒ thông tin không bị chật chội, chiều cao ngắn lại. */}
              <ul className="mt-4 grid gap-x-6 gap-y-2 border-t border-dashed border-slate-200 pt-4 text-sm sm:grid-cols-2">
                {guestTypes.map(({ type, label }) => {
                  const n = passengers.filter((p) => p.guestType === type).length;
                  return n ? (
                    <li key={type} className="flex items-baseline justify-between gap-3 text-slate-700"><span className="shrink-0">{label} × {n}</span><span className="tabular-nums font-semibold text-slate-900">{vnd(priceOf(type) * n)}</span></li>
                  ) : null;
                })}
              </ul>

              {/* ── Khối mã giảm giá / Voucher ── */}
              <div className="mt-4 border-t border-dashed border-slate-200 pt-4">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label htmlFor="voucher-code-input" className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                    <Ticket size={14} className="text-teal-700" />
                    {t("checkout.voucherLabel")}
                  </label>
                  {myVouchersList.length > 0 && (
                    <button
                      type="button"
                      disabled={validatingVoucher || formLocked}
                      onClick={() => {
                        setVoucherError("");
                        setVoucherPickerOpen(true);
                      }}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-50 ${
                        usableVoucherCount > 0
                          ? "bg-teal-50 text-teal-700 hover:bg-teal-100"
                          : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                      }`}
                    >
                      <span>
                        {usableVoucherCount > 0
                          ? t("checkout.voucherAvailableCount", { count: usableVoucherCount })
                          : `${myVouchersList.length} voucher không áp dụng`}
                      </span>
                      <ChevronRight size={13} />
                    </button>
                  )}
                </div>

                {!activeVoucher ? (
                  <div>
                    <div className="flex gap-2">
                      <input
                        id="voucher-code-input"
                        type="text"
                        disabled={formLocked || validatingVoucher}
                        placeholder={t("checkout.voucherPlaceholder")}
                        value={voucherInput}
                        onChange={(e) => {
                          setVoucherInput(e.target.value.toUpperCase());
                          if (voucherError) setVoucherError("");
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !formLocked) {
                            e.preventDefault();
                            handleValidateVoucher();
                          }
                        }}
                        className="flex-1 uppercase font-mono tracking-wider rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                      />
                      <button
                        type="button"
                        onClick={() => handleValidateVoucher()}
                        disabled={formLocked || validatingVoucher || !voucherInput.trim()}
                        className="inline-flex cursor-pointer items-center justify-center rounded-xl bg-teal-700 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed transition"
                      >
                        {validatingVoucher && !pickingCode ? <Loader2 size={13} className="animate-spin" /> : t("checkout.voucherApply")}
                      </button>
                    </div>

                    {/* Nút mở hộp chọn voucher từ ví (gọn, không liệt kê dàn hàng gây rối) */}
                    {myVouchersList.length > 0 && (
                      <button
                        type="button"
                        disabled={validatingVoucher || formLocked}
                        onClick={() => {
                          setVoucherError("");
                          setVoucherPickerOpen(true);
                        }}
                        className={`mt-2.5 flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition disabled:opacity-50 ${
                          usableVoucherCount > 0
                            ? "border-teal-200/90 bg-teal-50/60 hover:border-teal-300 hover:bg-teal-50"
                            : "border-slate-200 bg-slate-50 hover:bg-slate-100"
                        }`}
                      >
                        <span className={`flex min-w-0 items-center gap-2 text-xs font-semibold ${usableVoucherCount > 0 ? "text-teal-800" : "text-slate-600"}`}>
                          <Ticket size={15} className={`shrink-0 ${usableVoucherCount > 0 ? "text-teal-700" : "text-slate-400"}`} />
                          <span className="truncate">
                            {usableVoucherCount > 0
                              ? t("checkout.voucherFromWallet").replace(/:$/, "")
                              : `Xem ${myVouchersList.length} voucher không áp dụng cho tour này`}
                          </span>
                        </span>
                        <span className={`flex shrink-0 items-center gap-1 text-xs font-bold ${usableVoucherCount > 0 ? "text-teal-700" : "text-slate-500"}`}>
                          <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold tabular-nums ${usableVoucherCount > 0 ? "bg-teal-700 text-white" : "bg-slate-200 text-slate-600"}`}>
                            {usableVoucherCount}
                          </span>
                          <ChevronRight size={15} />
                        </span>
                      </button>
                    )}

                    {voucherError && !voucherPickerOpen && (
                      <p className="mt-2 text-xs font-semibold text-rose-600 flex items-start gap-1">
                        <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                        {voucherError}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5 text-xs font-bold text-emerald-800">
                        <Check size={14} className="shrink-0 text-emerald-600" />
                        <span className="truncate">{t("checkout.voucherApplied")}<span className="font-mono">{activeVoucher.voucherCode || voucherInput}</span></span>
                      </div>
                      {!formLocked && (
                        <button
                          type="button"
                          aria-label={t("checkout.voucherRemove")}
                          onClick={handleRemoveVoucher}
                          className="shrink-0 cursor-pointer rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                          title={t("checkout.voucherRemove")}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                    {activeVoucher.title && (
                      <p className="mt-0.5 text-xs text-emerald-700">{activeVoucher.title}</p>
                    )}
                    <p className="mt-1 text-xs font-semibold text-emerald-700">
                      {t("checkout.voucherDiscountAmount", { amount: vnd(discountAmount) })}
                    </p>
                  </div>
                )}
              </div>

              {discountAmount > 0 && (
                <div className="mt-3 flex items-center justify-between text-sm text-emerald-700 font-semibold border-t border-slate-100 pt-2">
                  <span>{t("checkout.voucherDiscountLabel")}</span>
                  <span className="tabular-nums">-{vnd(discountAmount)}</span>
                </div>
              )}

              <div className="mt-3 flex items-end justify-between border-t border-slate-200 pt-3">
                <span className="text-sm font-bold text-slate-800">{t("checkout.totalPayment")}</span>
                <div className="text-right">
                  {discountAmount > 0 && (
                    <div className="text-xs text-slate-400 line-through tabular-nums">
                      {vnd(total)}
                    </div>
                  )}
                  <span className="text-xl font-extrabold tabular-nums text-slate-900">{vnd(finalTotal)}</span>
                </div>
              </div>
              {error && (
                <div role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-700">
                  <p className="flex items-start gap-1.5"><AlertTriangle size={13} className="mt-px shrink-0" />{error}</p>
                  {pendingBooking && (
                    <p className="mt-1.5 font-normal text-rose-700">{t("checkout.pendingErrorBefore")}<b>{pendingBooking.bookingCode}</b>{t("checkout.pendingErrorMid")}<Link className="underline" href={ROUTES.TRIP_DETAIL(pendingBooking.id)}>{t("nav.myTrips")}</Link>{t("checkout.pendingErrorAfter")}</p>
                  )}
                </div>
              )}
              {/* Thông báo mang theo giấy tờ tùy thân + checkbox xác nhận (bắt buộc tick mới thanh toán được). */}
              <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5">
                <p className="flex items-start gap-2 text-xs font-semibold leading-relaxed text-amber-900">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-600" />
                  <span>
                    {t("checkout.docsNoticeBefore")}<b>{t("checkout.docsNoticeId")}</b>{t("checkout.docsNoticeMid")}<b>{t("checkout.docsNoticeBirthCert")}</b>{t("checkout.docsNoticeAfter")}
                  </span>
                </p>
                <label htmlFor="docs-ack"
                  className="mt-2.5 flex cursor-pointer items-start gap-2.5 rounded-lg bg-white/70 p-2.5 text-xs font-semibold leading-relaxed text-amber-900 hover:bg-white">
                  <input
                    id="docs-ack"
                    type="checkbox"
                    checked={docsAcknowledged}
                    onChange={(e) => setDocsAcknowledged(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-amber-600"
                  />
                  <span>{t("checkout.docsAckLabel")}</span>
                </label>
              </div>
              </div>
              {/* Nút thanh toán + điều khoản: ghim cố định ở đáy thẻ (không cuộn theo nội dung). */}
              <div className="lg:shrink-0">
              <button type="submit" disabled={busy || Boolean(held) || (!pendingBooking && capacityExceeded) || !docsAcknowledged || (!pendingBooking && touched && hasErrors)}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 py-3 text-[15px] font-bold text-white shadow-[0_6px_16px_rgba(234,88,12,0.3)] hover:bg-orange-700 disabled:translate-y-0 disabled:opacity-50 disabled:shadow-none transition duration-200 hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98] motion-reduce:transition-none cursor-pointer disabled:cursor-not-allowed">
                {busy ? <Loader2 size={17} className="animate-spin" /> : <CreditCard size={17} />}
                {pendingBooking ? t("checkout.retryPayment") : t("checkout.confirmAndPay")}
              </button>
              <p className="mt-2.5 flex items-start gap-1.5 text-xs text-slate-500"><Timer size={13} className="mt-px shrink-0 text-orange-600" />{t("checkout.holdTimerNote")}</p>
              <p className="mt-1.5 flex items-start gap-1.5 text-xs text-slate-500"><Lock size={13} className="mt-px shrink-0 text-teal-700" />{t("checkout.vnpayNote")}</p>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* ── Hộp chọn voucher từ ví (mở ra khi bấm "Chọn từ ví của bạn" hoặc "Có N voucher khả dụng") ── */}
      {voucherPickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]"
          onClick={() => !validatingVoucher && setVoucherPickerOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("checkout.voucherLabel")}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[min(520px,80vh)] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-teal-50 text-teal-700">
                  <Ticket size={16} />
                </span>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">{t("checkout.voucherLabel")}</h3>
                  <p className="text-[11px] text-slate-500">
                    {t("checkout.voucherAvailableCount", { count: usableVoucherCount })}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={validatingVoucher}
                onClick={() => setVoucherPickerOpen(false)}
                aria-label={t("common.close")}
                className="grid h-8 w-8 cursor-pointer place-items-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 disabled:opacity-40"
              >
                <X size={15} />
              </button>
            </div>

            {voucherError && (
              <div role="alert" className="mx-5 mt-3 flex items-start gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span>{voucherError}</span>
              </div>
            )}

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {(() => {
                const renderVoucherCard = (v, { eligible }) => {
                  const isSelected = eligible && activeVoucher && (activeVoucher.voucherCode || voucherInput) === v.userVoucherCode;
                  const isPickingThis = eligible && validatingVoucher && pickingCode === v.userVoucherCode;
                  return (
                    <button
                      key={v.userVoucherCode}
                      type="button"
                      disabled={!eligible || validatingVoucher}
                      onClick={() => {
                        if (!eligible) return;
                        setPickingCode(v.userVoucherCode);
                        setVoucherInput(v.userVoucherCode);
                        handleValidateVoucher(v.userVoucherCode);
                      }}
                      className={`flex w-full items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition ${
                        !eligible
                          ? "cursor-not-allowed border-slate-200/80 bg-slate-50/90 opacity-65"
                          : isSelected
                            ? "cursor-pointer border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500/30 disabled:opacity-60"
                            : "cursor-pointer border-slate-200 bg-white hover:border-teal-300 hover:bg-teal-50/40 disabled:opacity-60"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        {isPartnerVoucher(v) && v.partnerName && (
                          <span className="mb-1 inline-block rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                            {v.partnerName}
                          </span>
                        )}
                        <p className={`text-sm font-bold leading-snug ${eligible ? "text-slate-900" : "text-slate-600"}`}>
                          {v.voucherTitle}
                        </p>
                        <p className="mt-1 inline-block rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                          {v.userVoucherCode}
                        </p>
                        {!eligible && (
                          <p className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-amber-700">
                            <AlertTriangle size={12} className="shrink-0" />
                            <span>{t("checkout.voucherPartnerMismatch")}</span>
                          </p>
                        )}
                        {(v.expiryDate || v.expiresAt) && (
                          <p className="mt-1 text-[11px] text-slate-500">
                            {longDate(v.expiryDate || v.expiresAt, locale)}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0">
                        {!eligible ? (
                          <span className="rounded-lg bg-slate-200/80 px-2.5 py-1.5 text-[11px] font-semibold text-slate-500">
                            {t("checkout.voucherNotApplicable")}
                          </span>
                        ) : isPickingThis ? (
                          <Loader2 size={16} className="animate-spin text-teal-700" />
                        ) : isSelected ? (
                          <span className="grid h-6 w-6 place-items-center rounded-full bg-emerald-600 text-white">
                            <Check size={14} />
                          </span>
                        ) : (
                          <span className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-bold text-white">
                            {t("checkout.voucherApply")}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                };

                return (
                  <>
                    {platformVouchers.length > 0 && (
                      <section className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                            {t("checkout.voucherGroupPlatform")}
                          </h4>
                          <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10.5px] font-semibold text-teal-700">
                            {t("checkout.voucherGroupPlatformNote")}
                          </span>
                        </div>
                        <div className="space-y-2.5">
                          {platformVouchers.map((v) => renderVoucherCard(v, { eligible: true }))}
                        </div>
                      </section>
                    )}

                    {(applicablePartnerVouchers.length > 0 || otherPartnerVouchers.length > 0) && (
                      <section className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                            {t("checkout.voucherGroupPartner")}
                          </h4>
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-700">
                            {t("checkout.voucherGroupPartnerNote")}
                          </span>
                        </div>
                        <div className="space-y-2.5">
                          {applicablePartnerVouchers.map((v) => renderVoucherCard(v, { eligible: true }))}
                          {otherPartnerVouchers.map((v) => renderVoucherCard(v, { eligible: false }))}
                        </div>
                      </section>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* ── Modal nhập thông tin hành khách (đồng bộ cho mọi số lượng khách) — render qua Portal lên body (z-[100]) phủ kín cả Header & Robot AI ── */}
      {passengerModalOpen && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/55 p-4 sm:p-6 backdrop-blur-[2px]"
          onClick={closePassengerModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="passenger-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[min(90vh,860px)] w-[min(920px,95vw)] flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
          >
            {/* Header modal gọn, cố định */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-4 sm:px-8">
              <div className="min-w-0">
                <h2 id="passenger-modal-title" className="text-lg font-extrabold text-slate-900">
                  {t("checkout.passengerInfo")}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-500">
                    Đã điền đủ <b className="text-teal-700 tabular-nums">{completedCount}/{passengers.length}</b> hành khách
                  </span>
                  <button
                    type="button"
                    onClick={() => setModalFilter((f) => (f === "ALL" ? "INCOMPLETE" : "ALL"))}
                    className={`cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-bold transition ${
                      modalFilter === "INCOMPLETE"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {modalFilter === "INCOMPLETE"
                      ? `Đang lọc: Chưa hoàn tất (${passengers.length - completedCount})`
                      : "Chỉ xem chưa hoàn tất"}
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={closePassengerModal}
                aria-label={t("common.close")}
                className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200"
              >
                <X size={17} />
              </button>
            </div>

            {/* Vùng cuộn độc lập cho toàn bộ form hành khách (tiêu đề nhóm cuộn tự nhiên, KHÔNG sticky) */}
            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-6 py-5 sm:px-8 [scrollbar-width:thin]">
              {groupedPassengers.map(({ meta, items, birthRange }) => {
                const visibleItems = items.filter(({ index }) => {
                  const isComplete = Object.keys(errors[index] || {}).length === 0;
                  return !(modalFilter === "INCOMPLETE" && isComplete && index !== modalFocusIdx);
                });
                if (!visibleItems.length) return null;
                return (
                  <section key={meta.type} className="space-y-4">
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <UsersRound size={17} className="shrink-0 text-teal-700" />
                      <h3 className="text-sm font-extrabold text-teal-800">{meta.label}</h3>
                      <span className="text-xs text-slate-500">
                        ({meta.age}
                        {birthRange.max ? ` · sinh từ ${formatDateVn(birthRange.max)} trở về trước` : ""})
                      </span>
                    </div>

                    <div className="space-y-5">
                      {visibleItems.map(({ passenger: p, index: i, groupNumber }) => {
                        const rowErrs = errors[i] || {};
                        const isComplete = Object.keys(rowErrs).length === 0;
                        const isHighlighted = modalFocusIdx === i;
                        return (
                          <div
                            key={i}
                            id={`modal-passenger-${i}`}
                            className={`scroll-mt-4 rounded-2xl border p-4 sm:p-5 transition ${
                              isHighlighted
                                ? "border-teal-400 bg-teal-50/20 ring-2 ring-teal-500/15"
                                : isComplete
                                  ? "border-emerald-200 bg-white"
                                  : "border-slate-200 bg-white"
                            }`}
                          >
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="grid h-6 min-w-7 place-items-center rounded-lg bg-slate-100 px-2 text-xs font-extrabold tabular-nums text-slate-700">
                                  #{groupNumber}
                                </span>
                                <span className="text-sm font-extrabold text-slate-900">
                                  {meta.label} {groupNumber}
                                </span>
                                {p.isBooker && (
                                  <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10.5px] font-bold text-orange-700">
                                    {t("checkout.bookerBadge")}
                                  </span>
                                )}
                              </div>
                              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                isComplete
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-slate-100 text-slate-500"
                              }`}>
                                {isComplete ? "✓ Đủ thông tin" : "Chưa xong"}
                              </span>
                            </div>
                            {renderPassengerInputs(p, i)}
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}

              {modalFilter === "INCOMPLETE" && completedCount === passengers.length && (
                <p className="py-8 text-center text-sm font-bold text-emerald-700">
                  ✓ Tất cả {passengers.length} hành khách đã điền đủ thông tin hợp lệ!
                </p>
              )}
            </div>

            {/* Footer cố định */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/70 px-6 py-4 sm:px-8">
              <button
                type="button"
                disabled={formLocked}
                onClick={handleResetModalPassengers}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-300 bg-white px-6 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw size={13} />
                Đặt lại
              </button>
              <div className="flex items-center gap-3">
                <span className="hidden text-xs font-semibold text-slate-500 sm:inline">
                  {completedCount === passengers.length
                    ? `✓ Đủ ${passengers.length}/${passengers.length} hành khách`
                    : `Còn ${passengers.length - completedCount} hành khách chưa đủ`}
                </span>
                <button
                  type="button"
                  onClick={closePassengerModal}
                  className="cursor-pointer rounded-full bg-teal-700 px-8 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-teal-800"
                >
                  Xác nhận
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </form>
  );
}

/** Trang /checkout/[tourId]?date=yyyy-MM-dd&adult=2&child=1 — cần đăng nhập du khách. */
/**
 * Dựng lại form mỗi khi tour / ngày / số khách trên đường dẫn thay đổi.
 * ⚠️ cacheComponents giữ lại trang cũ khi điều hướng: không có `key` thì danh sách hành khách (tạo 1 lần
 * bằng useState) vẫn là của lần đặt trước — vd. chọn lại 2 người lớn mà vẫn hiện ô trẻ em, em bé.
 */
function KeyedCheckoutForm({ tourId }) {
  const params = useSearchParams();
  return <CheckoutForm key={`${tourId}?${params.toString()}`} tourId={tourId} />;
}

export default function CheckoutScreen({ tourId }) {
  return (
    <TouristShell>
      <RequireTourist>
        <KeyedCheckoutForm tourId={tourId} />
      </RequireTourist>
    </TouristShell>
  );
}
