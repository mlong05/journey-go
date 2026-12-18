"use client";

/**
 * Biểu mẫu đăng ký trở thành đối tác của JourneyGo.
 *
 *  1. Thông tin người đại diện (email + OTP 6 số, sđt, họ tên, chức vụ)
 *  2. Hồ sơ doanh nghiệp (tên, loại hình, MST, giấy tờ, địa chỉ, phạm vi)
 *  3. Thiết lập thanh toán (ngân hàng, số tài khoản, chủ tài khoản)
 *  4. Xác nhận & gửi đăng ký (tóm tắt hồ sơ + 3 cam kết bắt buộc)
 *
 *  • Lưu nháp tự động khi chuyển mục; có thể quay lại các mục đã điền để sửa.
 *  • Chỉ cho phép gửi đơn khi tất cả dữ liệu bắt buộc hợp lệ.
 *  • Cảnh báo khi rời trang mà còn thay đổi chưa được lưu.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import BrandLogo from "@/components/brand/BrandLogo";
import { ROUTES } from "@/constants/routes";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  CircleAlert,
  Clock,
  Compass,
  Download,
  FileSpreadsheet,
  FileText,
  Landmark,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Pencil,
  Phone,
  RefreshCw,
  Save,
  Shield,
  ShieldCheck,
  UserRound,
  Wallet,
} from "lucide-react";
import {
  downloadImportTemplate,
  getDraft,
  saveDraft,
  sendOtp,
  submitApplication,
  uploadDocument,
  verifyOtp,
} from "@/features/partnerapplication/services/partnerApplicationService";
import PartnerAddressFields from "@/features/partnerapplication/components/PartnerAddressFields";
import PartnerImportDialog from "@/features/partnerapplication/components/PartnerImportDialog";
import LegalDocumentModal from "@/features/partnerapplication/components/LegalDocumentModal";
import { Tooltip } from "@/components/ui";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import {
  CheckRow,
  Field,
  FileField,
  OptionCard,
  SearchableSelect,
  Select,
  TextArea,
  TextInput,
  buttonCls,
} from "@/features/partnerapplication/components/PartnerFormKit";
import {
  getPartnerTerms,
  getPrivacyPolicy,
} from "@/features/partnerapplication/constants/legalDocuments";
import { BANKS } from "@/constants/banks";
import {
  clearLocalDraft,
  hasMeaningfulDraftData,
  loadLocalDraft,
  sanitizeDraftPayloadForBackend,
  saveLocalDraft,
} from "@/features/partnerapplication/utils/draftStorage";
import {
  isValidPositionOther,
  isValidRepresentativeName,
  normalizePositionOther,
  normalizeRepresentativeName,
} from "@/features/partnerapplication/utils/nameValidation";
import { useT } from "@/i18n";

const STEPS = [
  { id: 1, labelKey: "home.pr.step.1", subKey: "home.pr.step.1.sub", icon: UserRound },
  { id: 2, labelKey: "home.pr.step.2", subKey: "home.pr.step.2.sub", icon: Building2 },
  { id: 3, labelKey: "home.pr.step.3", subKey: "home.pr.step.3.sub", icon: Wallet },
  { id: 4, labelKey: "home.pr.step.4", subKey: "home.pr.step.4.sub", icon: ShieldCheck },
];

const PARTNER_TYPES = [
  {
    value: "TRAVEL_AGENCY",
    labelKey: "home.pr.type.TRAVEL_AGENCY.label",
    hintKey: "home.pr.type.TRAVEL_AGENCY.hint",
    icon: Briefcase,
  },
  {
    value: "EXPERIENCE_PROVIDER",
    labelKey: "home.pr.type.EXPERIENCE_PROVIDER.label",
    hintKey: "home.pr.type.EXPERIENCE_PROVIDER.hint",
    icon: Compass,
  },
];

const POSITIONS = [
  { value: "OWNER", labelKey: "home.pr.pos.OWNER" },
  { value: "DIRECTOR", labelKey: "home.pr.pos.DIRECTOR" },
  { value: "MANAGER", labelKey: "home.pr.pos.MANAGER" },
  { value: "LEGAL_REPRESENTATIVE", labelKey: "home.pr.pos.LEGAL_REPRESENTATIVE" },
  { value: "AUTHORIZED_EMPLOYEE", labelKey: "home.pr.pos.AUTHORIZED_EMPLOYEE" },
  { value: "OTHER", labelKey: "home.pr.pos.OTHER" },
];

const EMPTY_FORM = {
  email: "",
  phone: "",
  representativeName: "",
  representativePosition: "",
  representativePositionOther: "",
  businessName: "",
  partnerType: "",
  travelScope: "",
  taxCode: "",
  businessRegistrationInfo: "",
  operationLicenseUrl: "",
  travelLicenseUrl: "",
  signatureDocumentUrl: "",
  businessRegistrationUrl: "",
  province: "",
  ward: "",
  addressDetail: "",
  businessScope: "",
  bankName: "",
  bankAccountNumber: "",
  bankAccountHolder: "",
  confirmedAuthority: false,
  agreedPartnerTerms: false,
  agreedPrivacyPolicy: false,
};

/** Kiểm tra hợp lệ theo mục — trả về map field → lỗi. */
function validateStep(step, form, t) {
  const errors = {};

  if (step === 1) {
    if (!form.email.trim()) errors.email = t("home.pr.err.emailRequired");
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
      errors.email = t("home.pr.err.emailInvalid");
    if (!form.phone.trim()) errors.phone = t("home.pr.err.phoneRequired");
    else if (!/^0\d{9,10}$/.test(form.phone.trim()))
      errors.phone = t("home.pr.err.phoneInvalid");
    if (!form.representativeName.trim())
      errors.representativeName = t("home.pr.err.repNameRequired");
    else if (!isValidRepresentativeName(form.representativeName))
      errors.representativeName = t("home.pr.err.repNameInvalid");
    if (!form.representativePosition)
      errors.representativePosition = t("home.pr.err.repPosRequired");
    else if (form.representativePosition === "OTHER") {
      if (!form.representativePositionOther.trim())
        errors.representativePositionOther = t("home.pr.err.repPosOtherRequired");
      else if (!isValidPositionOther(form.representativePositionOther))
        errors.representativePositionOther = t("home.pr.err.repPosOtherInvalid");
    }
  }

  if (step === 2) {
    if (!form.businessName.trim())
      errors.businessName = t("home.pr.err.businessNameRequired");
    if (!form.partnerType) errors.partnerType = t("home.pr.err.partnerTypeRequired");
    if (!form.taxCode.trim()) errors.taxCode = t("home.pr.err.taxCodeRequired");
    else if (!/^\d{10}$/.test(form.taxCode.trim()))
      errors.taxCode = t("home.pr.err.taxCodeInvalid");
    if (!form.businessRegistrationInfo.trim())
      errors.businessRegistrationInfo = t("home.pr.err.bizRegInfoRequired");
    if (!form.operationLicenseUrl)
      errors.operationLicenseUrl = t("home.pr.err.opLicenseRequired");
    if (!form.businessRegistrationUrl)
      errors.businessRegistrationUrl = t("home.pr.err.bizRegDocRequired");
    if (form.partnerType === "TRAVEL_AGENCY") {
      if (!form.travelScope)
        errors.travelScope = t("home.pr.err.travelScopeRequired");
      if (!form.travelLicenseUrl)
        errors.travelLicenseUrl = t("home.pr.err.travelLicenseRequired");
      if (!form.signatureDocumentUrl)
        errors.signatureDocumentUrl = t("home.pr.err.signatureDocRequired");
    }
    if (!form.province.trim()) errors.province = t("home.pr.err.provinceRequired");
    if (!form.ward.trim()) errors.ward = t("home.pr.err.wardRequired");
    if (!form.addressDetail.trim())
      errors.addressDetail = t("home.pr.err.addressDetailRequired");
    if (!form.businessScope.trim())
      errors.businessScope = t("home.pr.err.businessScopeRequired");
  }

  if (step === 3) {
    if (!form.bankName) errors.bankName = t("home.pr.err.bankNameRequired");
    if (!form.bankAccountNumber.trim())
      errors.bankAccountNumber = t("home.pr.err.bankAccRequired");
    else if (!/^[0-9A-Z]{6,20}$/.test(form.bankAccountNumber.trim()))
      errors.bankAccountNumber = t("home.pr.err.bankAccInvalid");
    if (!form.bankAccountHolder.trim())
      errors.bankAccountHolder = t("home.pr.err.bankHolderRequired");
  }

  if (step === 4) {
    if (!form.confirmedAuthority)
      errors.confirmedAuthority = t("home.pr.err.confirmedAuthority");
    if (!form.agreedPartnerTerms)
      errors.agreedPartnerTerms = t("home.pr.err.agreedPartnerTerms");
    if (!form.agreedPrivacyPolicy)
      errors.agreedPrivacyPolicy = t("home.pr.err.agreedPrivacyPolicy");
  }

  return errors;
}

/** Kiểm tra hợp lệ toàn bộ hồ sơ. */
function validateAll(form, t) {
  return [1, 2, 3, 4].reduce(
    (acc, step) => ({ ...acc, ...validateStep(step, form, t) }),
    {}
  );
}

/** Tiêu đề nhóm con bên trong form để phân tách trực quan các khối thông tin. */
function SectionGroupHeader({ title, subtitle }) {
  return (
    <div className="border-b border-slate-100 pb-2.5">
      <h3 className="text-sm font-bold text-slate-800">{title}</h3>
      {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
    </div>
  );
}

/** Khối tóm tắt 1 nhóm thông tin ở mục Xác nhận, có nút Chỉnh sửa nhanh. */
function SummaryCard({ title, onEdit, editLabel, rows }) {
  return (
    <div className="rounded-xl border border-slate-200/90 bg-slate-50/60 p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3 border-b border-slate-200/70 pb-2.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
          {title}
        </h3>
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-50"
        >
          <Pencil size={12} />
          {editLabel}
        </button>
      </div>
      <dl className="grid gap-x-8 gap-y-2.5 sm:grid-cols-2">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between gap-4 py-0.5">
            <dt className="shrink-0 text-xs font-medium text-slate-500">{k}</dt>
            <dd className="min-w-0 truncate text-right text-xs font-bold text-slate-800">
              <Tooltip content={v || "—"} className="block">
                <span className="block truncate">{v || "—"}</span>
              </Tooltip>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function PartnerRegisterPage() {
  const t = useT();
  const router = useRouter();
  const { confirm, confirmDialog } = useConfirm();

  const [step, setStep] = useState(1);
  const [maxReachedStep, setMaxReachedStep] = useState(1);
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});
  const [toast, setToast] = useState(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftSaved, setDraftSaved] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingField, setUploadingField] = useState("");
  const [fileNames, setFileNames] = useState({});
  const [submitted, setSubmitted] = useState(false);

  // ── Văn bản pháp lý & Import Excel ────────────────────────────────────────
  const [legalDoc, setLegalDoc] = useState(null); // "terms" | "privacy" | null
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);

  // ── Xác minh email & OTP ───────────────────────────────────────────────────
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpError, setOtpError] = useState("");
  const [otpLoading, setOtpLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [verificationToken, setVerificationToken] = useState("");
  const [, setEmailExists] = useState(false);

  const [hydrated, setHydrated] = useState(false);
  const hydratedRef = useRef(false);
  const dirtyRef = useRef(false);
  const lastSavedRef = useRef("");

  const showToast = useCallback((type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 5000);
  }, []);

  /** Điền bổ sung các trường còn trống từ bản nháp backend (không ghi đè dữ liệu người dùng vừa nhập). */
  const mergeServerDraftIntoForm = useCallback((prevForm, draft) => {
    if (!draft) return prevForm;
    const posCode =
      draft.representativePositionCode ||
      (POSITIONS.some((p) => p.value === draft.representativePosition)
        ? draft.representativePosition
        : "");
    const next = { ...prevForm };
    const pick = (key, incoming) => {
      if (!next[key] && incoming) {
        next[key] = incoming;
      }
    };
    pick("email", draft.email);
    pick("phone", draft.phone);
    pick("representativeName", draft.representativeName);
    pick("representativePosition", posCode);
    pick("representativePositionOther", draft.representativePositionOther);
    pick("businessName", draft.businessName);
    pick("partnerType", draft.partnerType);
    pick("travelScope", draft.travelScope);
    pick("taxCode", draft.taxCode);
    pick("businessRegistrationInfo", draft.businessRegistrationInfo);
    pick("operationLicenseUrl", draft.operationLicenseUrl);
    pick("travelLicenseUrl", draft.travelLicenseUrl);
    pick("signatureDocumentUrl", draft.signatureDocumentUrl);
    pick("businessRegistrationUrl", draft.businessRegistrationUrl);
    pick("province", draft.province);
    pick("ward", draft.ward);
    pick("addressDetail", draft.addressDetail);
    pick("businessScope", draft.businessScope);
    pick("bankName", draft.bankName);
    pick("bankAccountNumber", draft.bankAccountNumber);
    pick("bankAccountHolder", draft.bankAccountHolder);
    next.confirmedAuthority =
      Boolean(next.confirmedAuthority) || Boolean(draft.confirmedAuthority);
    next.agreedPartnerTerms =
      Boolean(next.agreedPartnerTerms) || Boolean(draft.agreedPartnerTerms);
    next.agreedPrivacyPolicy =
      Boolean(next.agreedPrivacyPolicy) || Boolean(draft.agreedPrivacyPolicy);
    return next;
  }, []);

  // Khôi phục bản nháp từ localStorage khi tải lại trang và đồng bộ với backend nếu đã xác minh email.
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    let cancelled = false;

    (async () => {
      const local = loadLocalDraft();
      if (!local) {
        if (!cancelled) setHydrated(true);
        return;
      }

      const restoredForm = { ...EMPTY_FORM, ...local.form };
      const restoredToken = local.verificationToken || "";
      const restoredStep = Math.min(4, Math.max(1, local.step || 1));
      const restoredMaxStep = Math.min(
        4,
        Math.max(restoredStep, local.maxReachedStep || 1)
      );
      const hasData = hasMeaningfulDraftData(restoredForm, restoredToken);

      if (!cancelled && hasData) {
        setForm(restoredForm);
        setFileNames(local.fileNames || {});
        setVerificationToken(restoredToken);
        setStep(restoredToken ? restoredStep : 1);
        setMaxReachedStep(restoredToken ? restoredMaxStep : 1);
        setDraftSaved(true);
        showToast("info", t("home.pr.toast.draftRestored"));
      }

      if (restoredToken && restoredForm.email?.trim()) {
        try {
          const serverDraft = await getDraft(
            restoredForm.email.trim(),
            restoredToken
          );
          if (!cancelled && serverDraft) {
            setForm((prev) => mergeServerDraftIntoForm(prev, serverDraft));
            const hasStep3 = Boolean(
              serverDraft.bankName ||
                serverDraft.bankAccountNumber ||
                serverDraft.bankAccountHolder
            );
            const hasStep2 = Boolean(
              serverDraft.businessName ||
                serverDraft.partnerType ||
                serverDraft.taxCode ||
                serverDraft.province
            );
            setMaxReachedStep((prev) =>
              Math.max(prev, hasStep3 ? 3 : hasStep2 ? 2 : 1)
            );
          }
        } catch (err) {
          if (!cancelled) {
            const code = err?.payload?.code || err?.code || "";
            const msg = String(err?.message || "");
            if (
              code === "PARTNER_APPLICATION_INVALID_STATUS" ||
              msg.includes("chờ duyệt") ||
              msg.includes("đã được duyệt")
            ) {
              clearLocalDraft();
              setForm(EMPTY_FORM);
              setFileNames({});
              setVerificationToken("");
              setStep(1);
              setMaxReachedStep(1);
              setDraftSaved(false);
              showToast("info", msg);
            } else if (
              err?.status === 400 ||
              err?.status === 401 ||
              err?.status === 403 ||
              code === "PARTNER_APPLICATION_EMAIL_NOT_VERIFIED" ||
              msg.toLowerCase().includes("xác minh")
            ) {
              setVerificationToken("");
              setStep(1);
              setMaxReachedStep(1);
              showToast("info", t("home.pr.toast.verifyExpired"));
            }
          }
        }
      }

      if (!cancelled) setHydrated(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [mergeServerDraftIntoForm, showToast, t]);

  // Tự động lưu bản nháp xuống localStorage mỗi khi dữ liệu thay đổi (đảm bảo F5 không mất dữ liệu).
  useEffect(() => {
    if (!hydrated || submitted) return;
    if (!hasMeaningfulDraftData(form, verificationToken)) return;
    saveLocalDraft({
      step,
      maxReachedStep,
      verificationToken,
      form,
      fileNames,
    });
  }, [
    fileNames,
    form,
    hydrated,
    maxReachedStep,
    step,
    submitted,
    verificationToken,
  ]);

  // Đếm ngược gửi lại OTP (60 giây).
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const setField = useCallback((key, value) => {
    dirtyRef.current = true;
    setDraftSaved(false);
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  // ── Tự động lưu nháp ───────────────────────────────────────────────────────
  const buildPayload = useCallback(
    (overrides = {}) => ({
      email: form.email.trim(),
      emailVerified: Boolean(verificationToken),
      verificationToken: verificationToken || null,
      phone: form.phone.trim(),
      representativeName: normalizeRepresentativeName(form.representativeName),
      representativePosition: form.representativePosition || null,
      representativePositionOther:
        form.representativePosition === "OTHER"
          ? normalizePositionOther(form.representativePositionOther) || null
          : null,
      businessName: form.businessName.trim(),
      partnerType: form.partnerType || null,
      travelScope: form.partnerType === "TRAVEL_AGENCY" ? form.travelScope || null : null,
      taxCode: form.taxCode.trim(),
      businessRegistrationInfo: form.businessRegistrationInfo.trim(),
      operationLicenseUrl: form.operationLicenseUrl || null,
      travelLicenseUrl: form.travelLicenseUrl || null,
      signatureDocumentUrl: form.signatureDocumentUrl || null,
      businessRegistrationUrl: form.businessRegistrationUrl || null,
      province: form.province.trim(),
      ward: form.ward.trim(),
      addressDetail: form.addressDetail.trim(),
      businessScope: form.businessScope.trim(),
      bankName: form.bankName || null,
      bankAccountNumber: form.bankAccountNumber.trim(),
      bankAccountHolder: form.bankAccountHolder.trim(),
      confirmedAuthority: form.confirmedAuthority,
      agreedPartnerTerms: form.agreedPartnerTerms,
      agreedPrivacyPolicy: form.agreedPrivacyPolicy,
      ...overrides,
    }),
    [form, verificationToken]
  );

  const persistDraft = useCallback(
    async (silent = true, force = false) => {
      if (!verificationToken || !form.email.trim()) return false;
      const sanitizedPayload = sanitizeDraftPayloadForBackend(buildPayload());
      const serialized = JSON.stringify(sanitizedPayload);
      if (!force && serialized === lastSavedRef.current) {
        if (!silent) {
          setDraftSaved(true);
          showToast("success", t("home.pr.toast.draftSaved"));
        }
        return true;
      }

      setSavingDraft(true);
      try {
        await saveDraft(sanitizedPayload);
        lastSavedRef.current = serialized;
        dirtyRef.current = false;
        setDraftSaved(true);
        if (!silent) showToast("success", t("home.pr.toast.draftSaved"));
        return true;
      } catch (err) {
        if (!silent)
          showToast("error", err?.message || t("home.pr.toast.draftFailed"));
        return false;
      } finally {
        setSavingDraft(false);
      }
    },
    [buildPayload, form.email, showToast, t, verificationToken]
  );

  // Tự động đồng bộ nháp lên backend sau 1.5s ngừng gõ khi email đã xác minh OTP.
  useEffect(() => {
    if (!hydrated || submitted || !verificationToken || !form.email.trim()) {
      return undefined;
    }
    if (!dirtyRef.current) return undefined;
    const timer = setTimeout(() => {
      persistDraft(true);
    }, 1500);
    return () => clearTimeout(timer);
  }, [form, hydrated, persistDraft, submitted, verificationToken]);

  const handleManualSaveDraft = async () => {
    if (hasMeaningfulDraftData(form, verificationToken)) {
      saveLocalDraft({
        step,
        maxReachedStep,
        verificationToken,
        form,
        fileNames,
      });
    }
    if (verificationToken && form.email.trim()) {
      await persistDraft(false, true);
    } else {
      dirtyRef.current = false;
      setDraftSaved(true);
      showToast("info", t("home.pr.toast.draftSavedLocal"));
    }
  };

  // Chỉ cảnh báo rời trang khi đang tải tệp hoặc đang gửi đơn (vì dữ liệu đã tự động lưu nháp).
  useEffect(() => {
    const handler = (e) => {
      if (uploadingField || submitting) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [submitting, uploadingField]);

  // ── Gửi & xác minh OTP ─────────────────────────────────────────────────────
  const handleSendOtp = async () => {
    const email = form.email.trim();
    if (!email) {
      setErrors((p) => ({ ...p, email: t("home.pr.err.emailRequired") }));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setErrors((p) => ({ ...p, email: t("home.pr.err.emailInvalid") }));
      return;
    }

    setOtpLoading(true);
    setOtpError("");
    try {
      await sendOtp(email);
      setOtpSent(true);
      setOtpCode("");
      setResendCooldown(60);
      showToast("success", t("home.pr.toast.otpSent"));
    } catch (err) {
      setOtpError(err?.message || t("home.pr.err.otpSendFailed"));
    } finally {
      setOtpLoading(false);
    }
  };

  const handleChangeEmail = () => {
    setVerificationToken("");
    setStep(1);
    setMaxReachedStep(1);
    lastSavedRef.current = "";
    setOtpSent(false);
    setOtpCode("");
    setOtpError("");
    setResendCooldown(0);
  };

  const handleVerifyOtp = async () => {
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setOtpError(t("home.pr.err.otpFormat"));
      return;
    }
    setOtpLoading(true);
    setOtpError("");
    try {
      const res = await verifyOtp(form.email.trim(), otpCode.trim());
      const nextToken = res?.verificationToken || "";
      setVerificationToken(nextToken);
      setEmailExists(Boolean(res?.accountExists));
      dirtyRef.current = true;

      if (res?.accountExists) {
        showToast("info", t("home.pr.toast.otpVerifiedExists"));
        setTimeout(() => router.push("/login"), 3500);
      } else {
        if (nextToken) {
          try {
            const serverDraft = await getDraft(form.email.trim(), nextToken);
            if (serverDraft) {
              setForm((prev) => mergeServerDraftIntoForm(prev, serverDraft));
              const hasStep3 = Boolean(
                serverDraft.bankName ||
                  serverDraft.bankAccountNumber ||
                  serverDraft.bankAccountHolder
              );
              const hasStep2 = Boolean(
                serverDraft.businessName ||
                  serverDraft.partnerType ||
                  serverDraft.taxCode ||
                  serverDraft.province
              );
              setMaxReachedStep((prev) =>
                Math.max(prev, hasStep3 ? 3 : hasStep2 ? 2 : 1)
              );
            }
          } catch (draftErr) {
            const msg = String(draftErr?.message || "");
            if (msg.includes("chờ duyệt") || msg.includes("đã được duyệt")) {
              showToast("info", msg);
            }
          }
        }
        showToast("success", t("home.pr.toast.otpVerified"));
      }
    } catch (err) {
      setOtpError(err?.message || t("home.pr.err.otpInvalid"));
    } finally {
      setOtpLoading(false);
    }
  };

  // ── Upload giấy tờ ────────────────────────────────────────────────────────
  const handleUpload = async (field, file) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast("error", t("home.pr.toast.fileTooLarge"));
      return;
    }
    if (!verificationToken) {
      showToast("error", t("home.pr.toast.verifyBeforeUpload"));
      return;
    }
    setUploadingField(field);
    try {
      const url = await uploadDocument(file, form.email.trim(), verificationToken);
      if (!url) throw new Error(t("home.pr.err.uploadNoUrl"));
      setField(field, url);
      setFileNames((prev) => ({ ...prev, [field]: file.name }));
      showToast("success", t("home.pr.toast.uploadSuccess"));
    } catch (err) {
      showToast("error", err?.message || t("home.pr.toast.uploadFailed"));
    } finally {
      setUploadingField("");
    }
  };

  // ── Điều hướng giữa các mục ───────────────────────────────────────────────
  const goToStep = (targetStep) => {
    setErrors({});
    setStep(targetStep);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const goNext = async () => {
    if (step === 1 && !verificationToken) {
      setOtpError(t("home.pr.err.verifyEmailFirst"));
      showToast("error", t("home.pr.toast.verifyEmailFirst"));
      return;
    }
    const stepErrors = validateStep(step, form, t);
    if (Object.keys(stepErrors).length > 0) {
      setErrors((p) => ({ ...p, ...stepErrors }));
      showToast("error", t("home.pr.toast.stepIncomplete"));
      return;
    }

    setErrors({});
    await persistDraft(true);
    const nextStep = Math.min(4, step + 1);
    setStep(nextStep);
    setMaxReachedStep((prev) => Math.max(prev, nextStep));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const goBack = () => {
    goToStep(Math.max(1, step - 1));
  };

  // ── Gửi đơn ───────────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    const allErrors = validateAll(form, t);
    if (Object.keys(allErrors).length > 0) {
      setErrors(allErrors);
      const firstStep = [1, 2, 3, 4].find((s) => Object.keys(validateStep(s, form, t)).length > 0);
      if (firstStep) setStep(firstStep);
      showToast("error", t("home.pr.toast.formIncomplete"));
      return;
    }
    if (!verificationToken) {
      setStep(1);
      showToast("error", t("home.pr.toast.emailNotVerified"));
      return;
    }

    const confirmed = await confirm({
      tone: "success",
      icon: "check",
      title: t("home.pr.confirm.title"),
      subject: form.businessName?.trim() || form.email?.trim() || undefined,
      description: t("home.pr.confirm.desc"),
      confirmLabel: t("home.pr.confirm.confirmLabel"),
      cancelLabel: t("home.pr.confirm.cancelLabel"),
    });
    if (!confirmed) return;

    setSubmitting(true);
    try {
      const result = await submitApplication(buildPayload());
      dirtyRef.current = false;
      clearLocalDraft();
      setDraftSaved(false);
      setSubmitted(true);
      router.replace(ROUTES.PARTNER_REGISTER_SUCCESS);
      return result;
    } catch (err) {
      showToast("error", err?.message || t("home.pr.toast.submitFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  // ── Tải file mẫu & Nhập từ Excel ──────────────────────────────────────────
  const handleDownloadTemplate = async () => {
    setDownloadingTemplate(true);
    try {
      await downloadImportTemplate({ sample: false });
    } catch (err) {
      showToast("error", err?.message || t("home.pr.import.errDownload"));
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleImported = async (importedData) => {
    if (!importedData) return;

    let updatedForm = null;
    setForm((prev) => {
      const next = { ...prev };
      const applyIfPresent = (key, val) => {
        if (val !== undefined && val !== null && String(val).trim() !== "") {
          next[key] = String(val);
        }
      };
      applyIfPresent("representativeName", importedData.representativeName);
      applyIfPresent("phone", importedData.phone);
      applyIfPresent("businessName", importedData.businessName);
      applyIfPresent("taxCode", importedData.taxCode);
      applyIfPresent(
        "businessRegistrationInfo",
        importedData.businessRegistrationInfo
      );
      applyIfPresent("addressDetail", importedData.addressDetail);
      applyIfPresent("businessScope", importedData.businessScope);
      applyIfPresent("bankAccountNumber", importedData.bankAccountNumber);
      applyIfPresent("bankAccountHolder", importedData.bankAccountHolder);
      updatedForm = next;
      return next;
    });

    const hasStep3 = Boolean(
      importedData.bankAccountNumber || importedData.bankAccountHolder
    );
    const hasStep2 = Boolean(
      importedData.businessName ||
        importedData.taxCode ||
        importedData.businessRegistrationInfo ||
        importedData.addressDetail ||
        importedData.businessScope
    );
    const nextMaxStep = hasStep3 ? 3 : hasStep2 ? 2 : 1;
    setMaxReachedStep((prev) => Math.max(prev, nextMaxStep));
    setErrors({});
    dirtyRef.current = false;
    setDraftSaved(true);
    setImportModalOpen(false);
    if (updatedForm) {
      saveLocalDraft({
        step,
        maxReachedStep: Math.max(maxReachedStep, nextMaxStep),
        verificationToken,
        form: updatedForm,
        fileNames,
      });
    }
    showToast("success", t("home.pr.import.toastSuccess"));
  };

  const stepProgress = useMemo(() => (step / STEPS.length) * 100, [step]);
  const partnerTermsDoc = useMemo(() => getPartnerTerms(t), [t]);
  const privacyPolicyDoc = useMemo(() => getPrivacyPolicy(t), [t]);
  const selectedPartnerType = PARTNER_TYPES.find((item) => item.value === form.partnerType);
  const selectedPositionMeta = POSITIONS.find((p) => p.value === form.representativePosition);
  const displayPosition =
    form.representativePosition === "OTHER"
      ? normalizePositionOther(form.representativePositionOther) || t("home.pr.pos.OTHER")
      : selectedPositionMeta
      ? t(selectedPositionMeta.labelKey)
      : "";
  const currentStepMeta = STEPS.find((s) => s.id === step) ?? STEPS[0];

  const fullAddress = [form.addressDetail, form.ward, form.province]
    .filter((part) => part && part.trim())
    .join(", ");

  return (
    <div className="flex min-h-dvh w-full flex-col bg-white text-slate-800 lg:flex-row">
      {/* ── Mobile Header (< lg) ── */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md lg:hidden">
        <div className="flex w-full items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <BrandLogo compact />
          <Link
            href={ROUTES.PARTNER_PROGRAM}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50/40 hover:text-emerald-800"
          >
            <ArrowLeft size={14} className="text-slate-400" />
            {t("home.pr.header.backPartner")}
          </Link>
        </div>
      </header>

      {/* ── Sidebar trái (Desktop): Nền xanh bạc hà dịu nhẹ, gọn gàng không hiện thanh cuộn cắt ngang trang ── */}
      <aside className="hidden overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-r border-emerald-900/[0.08] bg-gradient-to-b from-[#f4f9f6] via-[#eff6f2] to-[#e9f2ed] text-slate-800 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-[320px] lg:shrink-0 lg:flex-col lg:justify-between lg:px-6 lg:py-4 xl:w-[370px] xl:px-8 xl:py-5 2xl:w-[420px] 2xl:px-9 2xl:py-7">
        <div>
          {/* Logo thương hiệu cố định góc trên trái */}
          <div className="flex items-center justify-between">
            <BrandLogo />
          </div>

          {/* Tiêu đề & mô tả */}
          <div className="mt-4 2xl:mt-7">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-orange-500" />
              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-800">
                {t("home.pr.header.badge")}
              </span>
            </div>
            <h1 className="mt-1.5 text-lg font-bold tracking-tight text-slate-900 xl:text-xl 2xl:text-2xl">
              {t("home.pr.hero.title")}
            </h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 2xl:mt-2 2xl:text-[13px]">
              {t("home.pr.hero.desc")}
            </p>
          </div>

          {/* Vertical Stepper phong cách Editorial (đánh số 01–04) */}
          <nav aria-label="Tiến trình đăng ký" className="mt-4 2xl:mt-7">
            <ol className="space-y-0.5 2xl:space-y-1">
              {STEPS.map((s, idx) => {
                const isDone = step > s.id;
                const isActive = step === s.id;
                const canJump = s.id <= maxReachedStep && s.id !== step;
                const isLast = idx === STEPS.length - 1;
                const stepNum = String(s.id).padStart(2, "0");

                return (
                  <li key={s.id} className="relative">
                    {!isLast && (
                      <span
                        aria-hidden="true"
                        className={`absolute left-[22px] top-9 h-[calc(100%-20px)] w-px transition-colors 2xl:left-[23px] 2xl:top-11 2xl:h-[calc(100%-26px)] ${
                          isDone ? "bg-emerald-500/70" : "bg-slate-300/70"
                        }`}
                      />
                    )}
                    <button
                      type="button"
                      disabled={!canJump}
                      onClick={() => canJump && goToStep(s.id)}
                      aria-current={isActive ? "step" : undefined}
                      className={`group relative flex w-full items-start gap-3 rounded-xl px-2.5 py-1.5 text-left transition 2xl:gap-3.5 2xl:py-2.5 ${
                        isActive
                          ? "bg-white/85 shadow-xs ring-1 ring-emerald-900/[0.06]"
                          : canJump
                          ? "cursor-pointer hover:bg-white/50"
                          : "cursor-default"
                      }`}
                    >
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-full bg-emerald-700 2xl:bottom-2.5 2xl:top-2.5"
                        />
                      )}
                      <span
                        className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tabular-nums transition 2xl:h-8 2xl:w-8 2xl:text-xs ${
                          isDone
                            ? "bg-emerald-100 text-emerald-800"
                            : isActive
                            ? "bg-emerald-700 text-white"
                            : "border border-slate-200/90 bg-white/80 text-slate-400"
                        }`}
                      >
                        {isDone ? <Check size={13} strokeWidth={2.5} /> : stepNum}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={`block text-[13px] font-bold leading-snug ${
                            isActive
                              ? "text-slate-900"
                              : isDone
                              ? "text-slate-700 group-hover:text-emerald-800"
                              : "text-slate-400"
                          }`}
                        >
                          {t(s.labelKey)}
                        </span>
                        <span
                          className={`block text-[11px] leading-snug 2xl:mt-0.5 2xl:text-xs ${
                            isActive
                              ? "text-slate-600"
                              : isDone
                              ? "text-slate-500"
                              : "text-slate-400/80"
                          }`}
                        >
                          {t(s.subKey)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>
        </div>

        {/* Khối cam kết minh bạch tinh gọn, phân tách bằng đường kẻ mảnh */}
        <div className="mt-3 border-t border-emerald-900/10 pt-3 2xl:mt-7 2xl:pt-5">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-800/80 2xl:text-[11px]">
            {t("home.pr.sidebar.trustTitle")}
          </p>
          <ul className="mt-1.5 space-y-1 text-[11px] text-slate-600 2xl:mt-3 2xl:space-y-2.5 2xl:text-xs">
            <li className="flex items-start gap-2">
              <Clock size={13} className="mt-0.5 shrink-0 text-emerald-700" />
              <span>{t("home.pr.sidebar.trust1")}</span>
            </li>
            <li className="flex items-start gap-2">
              <Shield size={13} className="mt-0.5 shrink-0 text-emerald-700" />
              <span>{t("home.pr.sidebar.trust2")}</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-700" />
              <span>{t("home.pr.sidebar.trust3")}</span>
            </li>
          </ul>
        </div>
      </aside>

      {/* ── Vùng phải: Clean Canvas trắng sạch, trải đều không đóng hộp lồng nhau ── */}
      <div className="flex min-w-0 flex-1 flex-col bg-white">
        {/* Desktop Top Bar */}
        <div className="sticky top-0 z-20 hidden items-center justify-between border-b border-slate-100 bg-white/95 px-8 py-3.5 backdrop-blur-md lg:flex xl:px-14">
          <div className="flex items-center gap-2.5 text-xs font-medium text-slate-500">
            <span>{t("home.pr.header.badge")}</span>
            <span className="text-slate-300">/</span>
            <span className="font-semibold text-slate-800">{t(currentStepMeta.labelKey)}</span>
            {savingDraft ? (
              <span className="ml-3 inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                <Loader2 size={12} className="animate-spin text-emerald-600" />
                {t("home.pr.nav.savingDraft")}
              </span>
            ) : draftSaved ? (
              <span className="ml-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <CheckCircle2 size={12} />
                {t("home.pr.nav.draftSaved")}
              </span>
            ) : null}
          </div>

          <Link
            href={ROUTES.PARTNER_PROGRAM}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50/40 hover:text-emerald-800"
          >
            <ArrowLeft size={15} className="text-slate-400" />
            {t("home.pr.header.backPartner")}
          </Link>
        </div>

        {/* Main Form Canvas */}
        <main className="flex flex-1 flex-col justify-between">
          <div className="w-full px-5 py-6 sm:px-8 lg:px-12 lg:py-9 xl:px-16 2xl:px-20">
              {/* Mobile Progress Bar (< lg) */}
            <div className="mx-auto mb-6 w-full max-w-4xl rounded-2xl border border-emerald-900/10 bg-[#f4f9f6] p-4 lg:hidden">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h1 className="text-base font-bold text-slate-900">
                    {t("home.pr.hero.title")}
                  </h1>
                  <p className="mt-0.5 text-xs font-semibold text-emerald-800">
                    {t(currentStepMeta.labelKey)} · {String(step).padStart(2, "0")} /{" "}
                    {String(STEPS.length).padStart(2, "0")}
                  </p>
                </div>
                {savingDraft ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600 shadow-2xs">
                    <Loader2 size={11} className="animate-spin text-emerald-600" />
                    {t("home.pr.nav.savingDraft")}
                  </span>
                ) : draftSaved ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100/90 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                    <CheckCircle2 size={11} />
                    {t("home.pr.nav.draftSaved")}
                  </span>
                ) : null}
              </div>
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-emerald-900/10">
                <div
                  className="h-full rounded-full bg-emerald-700 transition-all duration-300"
                  style={{ width: `${stepProgress}%` }}
                />
              </div>
            </div>

            <div className="mx-auto w-full max-w-4xl 2xl:max-w-5xl">
              {/* Header của mục hiện tại */}
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-5">
                <div>
                  <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                    {t(`home.pr.s${step}.title`)}
                  </h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
                    {t(`home.pr.s${step}.desc`)}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs font-bold tabular-nums text-slate-600">
                  {String(step).padStart(2, "0")} / {String(STEPS.length).padStart(2, "0")}
                </span>
              </div>

              {/* Thanh tải template & nhập nhanh từ Excel (bước 1–3) */}
              {step <= 3 && (
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200/70 bg-emerald-50/40 px-4 py-3">
                  <div className="flex items-center gap-2.5 text-xs font-medium text-slate-700">
                    <FileSpreadsheet size={16} className="shrink-0 text-emerald-700" />
                    <span>{t("home.pr.import.toolbarHint")}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadTemplate}
                      disabled={downloadingTemplate}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3.5 text-xs font-semibold text-emerald-800 shadow-2xs transition hover:border-emerald-400 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {downloadingTemplate ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Download size={14} />
                      )}
                      {t("home.pr.import.downloadTemplateBtn")}
                    </button>

                    <Tooltip
                      content={
                        !verificationToken
                          ? t("home.pr.import.verifyFirstTooltip")
                          : ""
                      }
                    >
                      <button
                        type="button"
                        onClick={() => setImportModalOpen(true)}
                        disabled={!verificationToken}
                        className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition ${
                          verificationToken
                            ? "cursor-pointer bg-emerald-700 text-white shadow-sm shadow-emerald-700/15 hover:bg-emerald-800"
                            : "cursor-not-allowed border border-slate-200 bg-slate-100 text-slate-400"
                        }`}
                      >
                        <FileSpreadsheet size={14} />
                        {t("home.pr.import.importExcelBtn")}
                      </button>
                    </Tooltip>
                  </div>
                </div>
              )}

              {/* Nội dung biểu mẫu */}
              <div className="pt-6 sm:pt-7">
                {/* ── MỤC 1: THÔNG TIN NGƯỜI ĐẠI DIỆN ── */}
                {step === 1 && (
                  <section className="space-y-6">
                    {/* Sub-card Xác minh Email & OTP */}
                    <div
                      className={`rounded-2xl border p-5 transition ${
                        verificationToken
                          ? "border-emerald-200 bg-emerald-50/40"
                          : "border-slate-200 bg-slate-50/50"
                      }`}
                    >
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Mail size={16} className="text-emerald-700" />
                          <h3 className="text-sm font-bold text-slate-800">
                            {t("home.pr.s1.verifyCardTitle")}
                          </h3>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            verificationToken
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100/80 text-amber-800"
                          }`}
                        >
                          {verificationToken ? (
                            <>
                              <CheckCircle2 size={13} />
                              {t("home.pr.s1.statusVerified")}
                            </>
                          ) : (
                            t("home.pr.s1.statusUnverified")
                          )}
                        </span>
                      </div>

                      <Field
                        label={t("home.pr.s1.email")}
                        required
                        htmlFor="email"
                        error={errors.email}
                      >
                        <div className="flex flex-col gap-2.5 sm:flex-row">
                          <div className="flex-1">
                            <TextInput
                              id="email"
                              limit={150}
                              counter="never"
                              type="email"
                              value={form.email}
                              onChange={(e) => setField("email", e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && !otpSent && !otpLoading) {
                                  e.preventDefault();
                                  handleSendOtp();
                                }
                              }}
                              disabled={otpSent || Boolean(verificationToken)}
                              placeholder={t("home.pr.s1.emailPlaceholder")}
                              error={errors.email}
                            />
                          </div>

                          {!verificationToken && !otpSent && (
                            <button
                              type="button"
                              onClick={handleSendOtp}
                              disabled={otpLoading}
                              className={`${buttonCls("primary")} shrink-0`}
                            >
                              {otpLoading ? (
                                <Loader2 size={15} className="animate-spin" />
                              ) : (
                                <Mail size={15} />
                              )}
                              {t("home.pr.s1.sendOtpBtn")}
                            </button>
                          )}

                          {!verificationToken && otpSent && (
                            <div className="flex shrink-0 items-center gap-2">
                              <button
                                type="button"
                                onClick={handleSendOtp}
                                disabled={otpLoading || resendCooldown > 0}
                                className={buttonCls("subtle")}
                              >
                                <RefreshCw size={14} className={otpLoading ? "animate-spin" : ""} />
                                {resendCooldown > 0
                                  ? `${t("home.pr.s1.resendIn")} ${resendCooldown}s`
                                  : t("home.pr.s1.resendOtp")}
                              </button>
                              <button
                                type="button"
                                onClick={handleChangeEmail}
                                disabled={otpLoading}
                                className={buttonCls("outline")}
                              >
                                {t("home.pr.s1.changeEmail")}
                              </button>
                            </div>
                          )}

                          {verificationToken && (
                            <button
                              type="button"
                              onClick={handleChangeEmail}
                              disabled={otpLoading}
                              className={`${buttonCls("outline")} shrink-0`}
                            >
                              {t("home.pr.s1.changeEmail")}
                            </button>
                          )}
                        </div>
                      </Field>

                      {/* Ô nhập OTP khi đã gửi mã & chưa xác minh */}
                      {otpSent && !verificationToken && (
                        <div className="mt-4 rounded-xl border border-emerald-200 bg-white p-4 shadow-sm">
                          <Field label={t("home.pr.s1.otpLabel")} required htmlFor="otp">
                            <div className="flex flex-col gap-2.5 sm:flex-row">
                              <TextInput
                                id="otp"
                                inputMode="numeric"
                                maxLength={6}
                                autoFocus
                                value={otpCode}
                                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && !otpLoading) {
                                    e.preventDefault();
                                    handleVerifyOtp();
                                  }
                                }}
                                placeholder="000000"
                                className="flex-1 text-center font-mono text-lg font-bold tracking-[0.5em]"
                              />
                              <button
                                type="button"
                                onClick={handleVerifyOtp}
                                disabled={otpLoading || otpCode.length < 6}
                                className={`${buttonCls("success")} shrink-0`}
                              >
                                {otpLoading ? (
                                  <Loader2 size={15} className="animate-spin" />
                                ) : (
                                  <ShieldCheck size={16} />
                                )}
                                {t("home.pr.s1.verifyBtn")}
                              </button>
                            </div>
                          </Field>
                          <p className="mt-2.5 text-xs leading-relaxed text-slate-500">
                            {t("home.pr.s1.otpHint")}
                          </p>
                        </div>
                      )}

                      {otpError && (
                        <div className="mt-3.5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold leading-relaxed text-rose-700">
                          <CircleAlert size={15} className="mt-0.5 shrink-0" />
                          <span>{otpError}</span>
                        </div>
                      )}

                      {verificationToken && (
                        <div className="mt-3.5 flex items-center gap-2 text-xs font-semibold text-emerald-800">
                          <CheckCircle2 size={15} className="shrink-0 text-emerald-600" />
                          <span>{t("home.pr.s1.emailVerified")}</span>
                        </div>
                      )}
                    </div>

                    {/* Nhóm Thông tin liên hệ người đại diện */}
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                        <h3 className="text-sm font-bold text-slate-800">
                          {t("home.pr.s1.repSectionTitle")}
                        </h3>
                        {!verificationToken && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                            <Lock size={13} className="text-slate-400" />
                            {t("home.pr.s1.repLockedHint")}
                          </span>
                        )}
                      </div>

                      <div className="grid gap-5 sm:grid-cols-2">
                        <Field
                          label={t("home.pr.s1.repName")}
                          required
                          htmlFor="representativeName"
                          error={errors.representativeName}
                        >
                          <TextInput
                            id="representativeName"
                            limit={150}
                            value={form.representativeName}
                            onChange={(e) => setField("representativeName", e.target.value)}
                            onBlur={() => {
                              const normalized = normalizeRepresentativeName(
                                form.representativeName
                              );
                              if (normalized !== form.representativeName) {
                                setField("representativeName", normalized);
                              }
                              if (!normalized) {
                                setErrors((prev) => ({
                                  ...prev,
                                  representativeName: t("home.pr.err.repNameRequired"),
                                }));
                              } else if (!isValidRepresentativeName(normalized)) {
                                setErrors((prev) => ({
                                  ...prev,
                                  representativeName: t("home.pr.err.repNameInvalid"),
                                }));
                              }
                            }}
                            placeholder={t("home.pr.s1.repNamePlaceholder")}
                            error={errors.representativeName}
                            disabled={!verificationToken}
                          />
                        </Field>

                        <Field
                          label={t("home.pr.s1.phone")}
                          required
                          htmlFor="phone"
                          error={errors.phone}
                        >
                          <div className="relative">
                            <Phone
                              size={15}
                              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                            />
                            <TextInput
                              id="phone"
                              limit={20}
                              counter="never"
                              value={form.phone}
                              onChange={(e) => setField("phone", e.target.value)}
                              placeholder="0901234567"
                              error={errors.phone}
                              disabled={!verificationToken}
                              className="pl-10"
                            />
                          </div>
                        </Field>
                      </div>

                      <div className="grid gap-5 sm:grid-cols-2">
                        <Field
                          label={t("home.pr.s1.position")}
                          required
                          htmlFor="representativePosition"
                          error={errors.representativePosition}
                        >
                          <Select
                            id="representativePosition"
                            value={form.representativePosition}
                            onChange={(e) => {
                              const val = e.target.value;
                              setField("representativePosition", val);
                              if (val !== "OTHER") {
                                setField("representativePositionOther", "");
                              }
                            }}
                            error={errors.representativePosition}
                            disabled={!verificationToken}
                          >
                            <option value="">{t("home.pr.s1.positionPlaceholder")}</option>
                            {POSITIONS.map((p) => (
                              <option key={p.value} value={p.value}>
                                {t(p.labelKey)}
                              </option>
                            ))}
                          </Select>
                        </Field>

                        {form.representativePosition === "OTHER" && (
                          <Field
                            label={t("home.pr.s1.positionOther")}
                            required
                            htmlFor="representativePositionOther"
                            error={errors.representativePositionOther}
                          >
                            <TextInput
                              id="representativePositionOther"
                              limit={100}
                              value={form.representativePositionOther}
                              onChange={(e) =>
                                setField("representativePositionOther", e.target.value)
                              }
                              onBlur={() => {
                                const normalized = normalizePositionOther(
                                  form.representativePositionOther
                                );
                                if (normalized !== form.representativePositionOther) {
                                  setField("representativePositionOther", normalized);
                                }
                                if (!normalized) {
                                  setErrors((prev) => ({
                                    ...prev,
                                    representativePositionOther: t(
                                      "home.pr.err.repPosOtherRequired"
                                    ),
                                  }));
                                } else if (!isValidPositionOther(normalized)) {
                                  setErrors((prev) => ({
                                    ...prev,
                                    representativePositionOther: t(
                                      "home.pr.err.repPosOtherInvalid"
                                    ),
                                  }));
                                }
                              }}
                              placeholder={t("home.pr.s1.positionOtherPlaceholder")}
                              error={errors.representativePositionOther}
                              disabled={!verificationToken}
                            />
                          </Field>
                        )}
                      </div>
                    </div>
                  </section>
                )}

                {/* ── MỤC 2: HỒ SƠ DOANH NGHIỆP ── */}
                {step === 2 && (
                  <section className="space-y-7">
                    {/* Nhóm 1: Thông tin pháp lý */}
                    <div className="space-y-5">
                      <SectionGroupHeader title={t("home.pr.s2.groupLegal")} />

                      <Field
                        label={t("home.pr.s2.businessName")}
                        required
                        htmlFor="businessName"
                        error={errors.businessName}
                      >
                        <TextInput
                          id="businessName"
                          limit={200}
                          value={form.businessName}
                          onChange={(e) => setField("businessName", e.target.value)}
                          placeholder={t("home.pr.s2.businessNamePlaceholder")}
                          error={errors.businessName}
                        />
                      </Field>

                      <Field
                        label={t("home.pr.s2.partnerType")}
                        required
                        error={errors.partnerType}
                      >
                        <div className="grid gap-3.5 sm:grid-cols-2">
                          {PARTNER_TYPES.map((item) => (
                            <OptionCard
                              key={item.value}
                              icon={item.icon}
                              selected={form.partnerType === item.value}
                              onClick={() => setField("partnerType", item.value)}
                              title={t(item.labelKey)}
                              hint={t(item.hintKey)}
                            />
                          ))}
                        </div>
                      </Field>

                      {form.partnerType === "TRAVEL_AGENCY" && (
                        <div className="rounded-xl border border-amber-200/90 bg-amber-50/50 p-4">
                          <Field
                            label={t("home.pr.s2.travelScope")}
                            required
                            error={errors.travelScope}
                          >
                            <div className="grid gap-3 sm:grid-cols-2">
                              {["INTERNATIONAL", "DOMESTIC"].map((scopeVal) => {
                                const active = form.travelScope === scopeVal;
                                return (
                                  <button
                                    key={scopeVal}
                                    type="button"
                                    role="radio"
                                    aria-checked={active}
                                    onClick={() => setField("travelScope", scopeVal)}
                                    className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left text-xs font-semibold transition ${
                                      active
                                        ? "border-emerald-500 bg-white text-emerald-800 shadow-sm ring-2 ring-emerald-200/70"
                                        : "border-amber-200/80 bg-white/70 text-slate-700 hover:border-emerald-300 hover:bg-white"
                                    }`}
                                  >
                                    <span
                                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                        active ? "border-emerald-600" : "border-slate-300"
                                      }`}
                                    >
                                      {active && (
                                        <span className="h-2 w-2 rounded-full bg-emerald-600" />
                                      )}
                                    </span>
                                    <span>{t(`home.pr.s2.travelScope.${scopeVal}`)}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </Field>
                        </div>
                      )}

                      <div className="grid gap-5 sm:grid-cols-2">
                        <Field
                          label={t("home.pr.s2.taxCode")}
                          required
                          htmlFor="taxCode"
                          error={errors.taxCode}
                        >
                          <TextInput
                            id="taxCode"
                            limit={10}
                            counter="never"
                            value={form.taxCode}
                            onChange={(e) => setField("taxCode", e.target.value)}
                            placeholder="0101234567"
                            error={errors.taxCode}
                            className="tabular-nums"
                          />
                          {!errors.taxCode && (() => {
                            const len = (form.taxCode || "").length;
                            const remaining = Math.max(0, 10 - len);
                            return remaining === 0 ? (
                              <p className="mt-1.5 text-xs font-medium tabular-nums text-amber-700">
                                {t("home.pr.s2.taxCodeFull")}
                              </p>
                            ) : (
                              <p className="mt-1.5 text-xs tabular-nums text-slate-500">
                                {t("home.pr.s2.taxCodeRemaining", { remaining, count: len })}
                              </p>
                            );
                          })()}
                        </Field>
                        <Field
                          label={t("home.pr.s2.bizRegInfo")}
                          required
                          htmlFor="businessRegistrationInfo"
                          error={errors.businessRegistrationInfo}
                        >
                          <TextInput
                            id="businessRegistrationInfo"
                            limit={500}
                            value={form.businessRegistrationInfo}
                            onChange={(e) =>
                              setField("businessRegistrationInfo", e.target.value)
                            }
                            placeholder={t("home.pr.s2.bizRegInfoPlaceholder")}
                            error={errors.businessRegistrationInfo}
                          />
                        </Field>
                      </div>
                    </div>

                    {/* Nhóm 2: Tài liệu đính kèm */}
                    <div className="space-y-4">
                      <SectionGroupHeader
                        title={t("home.pr.s2.groupDocs")}
                        subtitle={t("home.pr.s2.groupDocsHint")}
                      />

                      <div className="grid gap-5 sm:grid-cols-2">
                        <FileField
                          t={t}
                          label={t("home.pr.s2.opLicense")}
                          required
                          field="operationLicenseUrl"
                          value={form.operationLicenseUrl}
                          fileName={
                            fileNames.operationLicenseUrl ||
                            (form.operationLicenseUrl
                              ? form.operationLicenseUrl.split("/").pop()
                              : "")
                          }
                          uploading={uploadingField === "operationLicenseUrl"}
                          onSelect={(file) => handleUpload("operationLicenseUrl", file)}
                          onClear={() => {
                            setField("operationLicenseUrl", "");
                            setFileNames((prev) => ({ ...prev, operationLicenseUrl: "" }));
                          }}
                          error={errors.operationLicenseUrl}
                        />
                        <FileField
                          t={t}
                          label={t("home.pr.s2.bizRegDoc")}
                          required
                          field="businessRegistrationUrl"
                          value={form.businessRegistrationUrl}
                          fileName={
                            fileNames.businessRegistrationUrl ||
                            (form.businessRegistrationUrl
                              ? form.businessRegistrationUrl.split("/").pop()
                              : "")
                          }
                          uploading={uploadingField === "businessRegistrationUrl"}
                          onSelect={(file) => handleUpload("businessRegistrationUrl", file)}
                          onClear={() => {
                            setField("businessRegistrationUrl", "");
                            setFileNames((prev) => ({ ...prev, businessRegistrationUrl: "" }));
                          }}
                          error={errors.businessRegistrationUrl}
                        />
                      </div>

                      {form.partnerType === "TRAVEL_AGENCY" && (
                        <div className="grid gap-5 sm:grid-cols-2">
                          <FileField
                            t={t}
                            label={t("home.pr.s2.travelLicense")}
                            required
                            field="travelLicenseUrl"
                            value={form.travelLicenseUrl}
                            fileName={
                              fileNames.travelLicenseUrl ||
                              (form.travelLicenseUrl
                                ? form.travelLicenseUrl.split("/").pop()
                                : "")
                            }
                            uploading={uploadingField === "travelLicenseUrl"}
                            onSelect={(file) => handleUpload("travelLicenseUrl", file)}
                            onClear={() => {
                              setField("travelLicenseUrl", "");
                              setFileNames((prev) => ({ ...prev, travelLicenseUrl: "" }));
                            }}
                            error={errors.travelLicenseUrl}
                          />
                          <FileField
                            t={t}
                            label={t("home.pr.s2.signatureDoc")}
                            required
                            field="signatureDocumentUrl"
                            value={form.signatureDocumentUrl}
                            fileName={
                              fileNames.signatureDocumentUrl ||
                              (form.signatureDocumentUrl
                                ? form.signatureDocumentUrl.split("/").pop()
                                : "")
                            }
                            uploading={uploadingField === "signatureDocumentUrl"}
                            onSelect={(file) => handleUpload("signatureDocumentUrl", file)}
                            onClear={() => {
                              setField("signatureDocumentUrl", "");
                              setFileNames((prev) => ({ ...prev, signatureDocumentUrl: "" }));
                            }}
                            error={errors.signatureDocumentUrl}
                          />
                        </div>
                      )}
                    </div>

                    {/* Nhóm 3: Địa chỉ & Phạm vi hoạt động */}
                    <div className="space-y-5">
                      <SectionGroupHeader title={t("home.pr.s2.groupAddress")} />

                      <PartnerAddressFields
                        t={t}
                        accent="emerald"
                        value={{
                          province: form.province,
                          ward: form.ward,
                        }}
                        onChange={({ province, ward }) => {
                          setField("province", province ?? "");
                          setField("ward", ward ?? "");
                        }}
                        errors={errors}
                      />

                      <Field
                        label={t("home.pr.s2.addressDetail")}
                        required
                        htmlFor="addressDetail"
                        error={errors.addressDetail}
                        hint={
                          <span className="inline-flex items-center gap-1">
                            <MapPin size={12} /> {t("home.pr.s2.addressDetailHint")}
                          </span>
                        }
                      >
                        <TextInput
                          id="addressDetail"
                          limit={255}
                          value={form.addressDetail}
                          onChange={(e) => setField("addressDetail", e.target.value)}
                          placeholder={t("home.pr.s2.addressDetailPlaceholder")}
                          error={errors.addressDetail}
                        />
                      </Field>

                      <Field
                        label={t("home.pr.s2.businessScope")}
                        required
                        htmlFor="businessScope"
                        error={errors.businessScope}
                      >
                        <TextArea
                          id="businessScope"
                          limit={1000}
                          rows={3}
                          value={form.businessScope}
                          onChange={(e) => setField("businessScope", e.target.value)}
                          placeholder={t("home.pr.s2.businessScopePlaceholder")}
                          error={errors.businessScope}
                          className="resize-none"
                        />
                      </Field>
                    </div>
                  </section>
                )}

                {/* ── MỤC 3: THIẾT LẬP THANH TOÁN ── */}
                {step === 3 && (
                  <section className="space-y-5">
                    <Field
                      label={t("home.pr.s3.bankName")}
                      required
                      htmlFor="bankName"
                      error={errors.bankName}
                    >
                      <SearchableSelect
                        id="bankName"
                        options={BANKS}
                        value={form.bankName}
                        onChange={(val) => setField("bankName", val)}
                        placeholder={t("home.pr.s3.bankSearchPlaceholder")}
                        emptyText={t("home.pr.s3.bankNoResults")}
                        error={errors.bankName}
                      />
                    </Field>

                    <div className="grid gap-5 sm:grid-cols-2">
                      <Field
                        label={t("home.pr.s3.bankAccount")}
                        required
                        htmlFor="bankAccountNumber"
                        error={errors.bankAccountNumber}
                      >
                        <TextInput
                          id="bankAccountNumber"
                          limit={20}
                          counter="never"
                          value={form.bankAccountNumber}
                          onChange={(e) =>
                            setField("bankAccountNumber", e.target.value.toUpperCase())
                          }
                          placeholder="0123456789"
                          error={errors.bankAccountNumber}
                          className="font-mono tabular-nums"
                        />
                      </Field>

                      <Field
                        label={t("home.pr.s3.bankHolder")}
                        required
                        htmlFor="bankAccountHolder"
                        error={errors.bankAccountHolder}
                        hint={t("home.pr.s3.bankHolderHint")}
                      >
                        <TextInput
                          id="bankAccountHolder"
                          limit={150}
                          value={form.bankAccountHolder}
                          onChange={(e) =>
                            setField("bankAccountHolder", e.target.value.toUpperCase())
                          }
                          placeholder="NGUYEN VAN A"
                          error={errors.bankAccountHolder}
                        />
                      </Field>
                    </div>

                    <div className="flex items-start gap-3.5 rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-4">
                      <Landmark size={19} className="mt-0.5 shrink-0 text-emerald-700" />
                      <p className="text-[13px] leading-relaxed text-slate-700">
                        {t("home.pr.s3.bankNote")}
                      </p>
                    </div>
                  </section>
                )}

                {/* ── MỤC 4: XÁC NHẬN & GỬI ĐĂNG KÝ ── */}
                {step === 4 && (
                  <section className="space-y-6">
                    {/* Tóm tắt chia 3 nhóm có nút Chỉnh sửa nhanh */}
                    <div className="space-y-3.5">
                      <SummaryCard
                        title={t("home.pr.step.1")}
                        editLabel={t("home.pr.s4.edit")}
                        onEdit={() => goToStep(1)}
                        rows={[
                          [t("home.pr.s4.summary.email"), form.email],
                          [t("home.pr.s4.summary.rep"), form.representativeName],
                          [t("home.pr.s1.position"), displayPosition],
                          [t("home.pr.s4.summary.phone"), form.phone],
                        ]}
                      />

                      <SummaryCard
                        title={t("home.pr.step.2")}
                        editLabel={t("home.pr.s4.edit")}
                        onEdit={() => goToStep(2)}
                        rows={[
                          [t("home.pr.s4.summary.business"), form.businessName],
                          [
                            t("home.pr.s4.summary.type"),
                            selectedPartnerType ? t(selectedPartnerType.labelKey) : "—",
                          ],
                          [t("home.pr.s4.summary.taxCode"), form.taxCode],
                          [t("home.pr.s4.summary.address"), fullAddress],
                        ]}
                      />

                      <SummaryCard
                        title={t("home.pr.step.3")}
                        editLabel={t("home.pr.s4.edit")}
                        onEdit={() => goToStep(3)}
                        rows={[
                          [t("home.pr.s4.summary.bank"), form.bankName],
                          [t("home.pr.s4.summary.bankAcc"), form.bankAccountNumber],
                          [t("home.pr.s4.summary.bankHolder"), form.bankAccountHolder],
                        ]}
                      />
                    </div>

                    {/* 3 Checkbox cam kết */}
                    <div className="space-y-3">
                      <SectionGroupHeader title={t("home.pr.s4.consentTitle")} />
                      {[
                        {
                          field: "confirmedAuthority",
                          label: t("home.pr.s4.confirmAuthority"),
                        },
                        {
                          field: "agreedPartnerTerms",
                          label: (
                            <>
                              {t("home.pr.s4.agreeTermsBefore")}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setLegalDoc("terms");
                                }}
                                className="font-bold text-emerald-700 underline decoration-2 underline-offset-2 transition hover:text-emerald-900"
                              >
                                {t("home.pr.s4.agreeTermsLink")}
                              </button>
                              {t("home.pr.s4.agreeTermsAfter")}
                            </>
                          ),
                        },
                        {
                          field: "agreedPrivacyPolicy",
                          label: (
                            <>
                              {t("home.pr.s4.agreePrivacyBefore")}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setLegalDoc("privacy");
                                }}
                                className="font-bold text-emerald-700 underline decoration-2 underline-offset-2 transition hover:text-emerald-900"
                              >
                                {t("home.pr.s4.agreePrivacyLink")}
                              </button>
                              {t("home.pr.s4.agreePrivacyAfter")}
                            </>
                          ),
                        },
                      ].map((c) => (
                        <div key={c.field}>
                          <CheckRow
                            checked={form[c.field]}
                            onChange={(e) => setField(c.field, e.target.checked)}
                          >
                            {c.label}
                          </CheckRow>
                          {errors[c.field] && (
                            <p className="mt-1.5 flex items-start gap-1.5 text-xs font-medium leading-relaxed text-rose-600">
                              <CircleAlert size={13} className="mt-0.5 shrink-0" />
                              <span>{errors[c.field]}</span>
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </div>
          </div>

          {/* Thanh điều hướng & hỗ trợ ghim gọn ở đáy vùng làm việc */}
          <div className="border-t border-slate-100 bg-slate-50/50 px-5 py-4 sm:px-8 lg:px-12 xl:px-16 2xl:px-20">
            <div className="mx-auto flex w-full max-w-4xl flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between 2xl:max-w-5xl">
              <div className="flex flex-wrap items-center gap-4">
                {step > 1 && (
                  <button
                    type="button"
                    onClick={goBack}
                    className={`${buttonCls("outline")} w-full sm:w-auto`}
                  >
                    <ArrowLeft size={16} /> {t("home.pr.nav.back")}
                  </button>
                )}
                <p className="text-xs text-slate-500">
                  {t("home.pr.footer.haveAccount")}{" "}
                  <Link
                    href={ROUTES.LOGIN}
                    className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-900"
                  >
                    {t("common.login")}
                  </Link>{" "}
                  ·{" "}
                  <Link
                    href={ROUTES.LOGIN}
                    className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-900"
                  >
                    {t("home.pr.footer.forgotPassword")}
                  </Link>
                </p>
              </div>

              <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={handleManualSaveDraft}
                  disabled={savingDraft || submitting}
                  className={`${buttonCls("outline")} w-full sm:w-auto`}
                >
                  {savingDraft ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <Save size={15} />
                  )}
                  {t("home.pr.nav.saveDraft")}
                </button>

                {step < 4 ? (
                  <button
                    type="button"
                    onClick={goNext}
                    disabled={step === 1 && !verificationToken}
                    className={`${buttonCls("primary")} w-full sm:w-auto`}
                  >
                    {t("home.pr.nav.next")} <ArrowRight size={16} />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={submitting}
                    className={`${buttonCls("success")} w-full sm:w-auto`}
                  >
                    {submitting ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <FileText size={16} />
                    )}
                    {submitting ? t("home.pr.nav.submitting") : t("home.pr.nav.submit")}
                  </button>
                )}
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* Modal nhập hồ sơ từ Excel */}
      <PartnerImportDialog
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        email={form.email.trim()}
        verificationToken={verificationToken}
        onImported={handleImported}
      />

      {/* Modal văn bản pháp lý */}
      <LegalDocumentModal
        open={legalDoc === "terms"}
        title={partnerTermsDoc.title}
        sections={partnerTermsDoc.sections}
        onClose={() => setLegalDoc(null)}
      />
      <LegalDocumentModal
        open={legalDoc === "privacy"}
        title={privacyPolicyDoc.title}
        sections={privacyPolicyDoc.sections}
        onClose={() => setLegalDoc(null)}
      />
      {confirmDialog}

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex max-w-md items-center gap-2.5 rounded-2xl px-4 py-3 text-xs font-bold text-white shadow-xl ${
            toast.type === "error"
              ? "bg-rose-600"
              : toast.type === "info"
              ? "bg-slate-800"
              : "bg-emerald-600"
          }`}
        >
          {toast.type === "error" ? (
            <CircleAlert size={16} className="shrink-0" />
          ) : (
            <CheckCircle2 size={16} className="shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
