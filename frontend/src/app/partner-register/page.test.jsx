import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PARTNER_DRAFT_STORAGE_KEY } from "@/features/partnerapplication/utils/draftStorage";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/partner-register",
}));

vi.mock("@/features/partnerapplication/services/partnerApplicationService", () => ({
  sendOtp: vi.fn(),
  verifyOtp: vi.fn(),
  saveDraft: vi.fn(),
  getDraft: vi.fn(),
  submitApplication: vi.fn(),
  uploadDocument: vi.fn(),
  downloadImportTemplate: vi.fn(),
  previewImportExcel: vi.fn(),
  importExcel: vi.fn(),
}));

vi.mock("@/features/partnerapplication/services/partnerAddressService", () => ({
  default: {
    getProvinces: vi.fn().mockResolvedValue([]),
    getWardsByProvince: vi.fn().mockResolvedValue([]),
    normalizeForSearch: (v) => String(v || "").toLowerCase().trim(),
  },
  getProvinces: vi.fn().mockResolvedValue([]),
  getWardsByProvince: vi.fn().mockResolvedValue([]),
  normalizeForSearch: (v) => String(v || "").toLowerCase().trim(),
}));

const PartnerRegisterPage = (await import("@/app/partner-register/page")).default;
const partnerAddressService = (
  await import("@/features/partnerapplication/services/partnerAddressService")
).default;
const {
  sendOtp,
  verifyOtp,
  getDraft,
  saveDraft,
  downloadImportTemplate,
} = await import("@/features/partnerapplication/services/partnerApplicationService");

describe("PartnerRegisterPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    getDraft.mockResolvedValue(null);
    saveDraft.mockResolvedValue({});
    partnerAddressService.getProvinces.mockResolvedValue([]);
    partnerAddressService.getWardsByProvince.mockResolvedValue([]);
  });

  it("keeps template download enabled and unlocks Excel import only after OTP verification", async () => {
    sendOtp.mockResolvedValue({});
    verifyOtp.mockResolvedValue({
      email: "partner@example.com",
      accountExists: false,
      verificationToken: "verified-tok-1",
    });

    const user = userEvent.setup();
    render(<PartnerRegisterPage />);

    const downloadBtn = screen.getByRole("button", { name: /Tải file mẫu/i });
    const importBtn = screen.getByRole("button", { name: /Nhập từ Excel/i });

    expect(downloadBtn).toBeEnabled();
    expect(importBtn).toBeDisabled();

    await user.click(downloadBtn);
    expect(downloadImportTemplate).toHaveBeenCalledWith({ sample: false });

    const emailInput = screen.getByPlaceholderText("doanhnghiep@example.com");
    await user.type(emailInput, "partner@example.com");
    await user.click(screen.getByRole("button", { name: /Gửi mã OTP/i }));

    const otpInput = await screen.findByPlaceholderText("000000");
    await user.type(otpInput, "123456");
    await user.click(screen.getByRole("button", { name: /^Xác minh$/i }));

    await waitFor(() => {
      expect(importBtn).toBeEnabled();
    });
  });

  it("renders Chức vụ field matching single-column width (no sm:col-span-2) when OTHER is not selected", async () => {
    render(<PartnerRegisterPage />);
    const positionSelect = screen.getByLabelText(/Chức vụ/i);
    const fieldWrapper = positionSelect.closest("div");
    expect(fieldWrapper).not.toBeNull();
    expect(fieldWrapper.className).not.toContain("sm:col-span-2");
  });

  it("persists draft to localStorage and restores form, step, and verificationToken after reload", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<PartnerRegisterPage />);

    const emailInput = screen.getByPlaceholderText("doanhnghiep@example.com");
    await user.type(emailInput, "reload-test@example.com");

    await waitFor(() => {
      const savedRaw = window.localStorage.getItem(PARTNER_DRAFT_STORAGE_KEY);
      expect(savedRaw).toBeTruthy();
      expect(JSON.parse(savedRaw).form.email).toBe("reload-test@example.com");
    });

    // Simulate verified state saved at step 2 before reload
    window.localStorage.setItem(
      PARTNER_DRAFT_STORAGE_KEY,
      JSON.stringify({
        step: 2,
        maxReachedStep: 2,
        verificationToken: "tok-reload",
        form: {
          email: "reload-test@example.com",
          representativeName: "Nguyễn Văn A",
          phone: "0901234567",
          representativePosition: "DIRECTOR",
          businessName: "Công ty Di sản",
        },
        fileNames: {},
      })
    );
    unmount();

    render(<PartnerRegisterPage />);

    await waitFor(() => {
      expect(screen.getByDisplayValue("Công ty Di sản")).toBeInTheDocument();
    });
    expect(getDraft).toHaveBeenCalledWith("reload-test@example.com", "tok-reload");
    expect(screen.getByRole("button", { name: /Nhập từ Excel/i })).toBeEnabled();
  });

  it("allows changing or re-verifying email from a restored verified draft without losing typed data", async () => {
    window.localStorage.setItem(
      PARTNER_DRAFT_STORAGE_KEY,
      JSON.stringify({
        step: 1,
        maxReachedStep: 2,
        verificationToken: "tok-old",
        form: {
          email: "old-partner@example.com",
          representativeName: "Trần Văn B",
          phone: "0912345678",
        },
        fileNames: {},
      })
    );

    const user = userEvent.setup();
    render(<PartnerRegisterPage />);

    const emailInput = await screen.findByDisplayValue("old-partner@example.com");
    expect(emailInput).toBeDisabled();
    expect(screen.getByRole("button", { name: /Nhập từ Excel/i })).toBeEnabled();

    const changeEmailBtn = screen.getByRole("button", { name: /Đổi email/i });
    await user.click(changeEmailBtn);

    await waitFor(() => {
      expect(emailInput).toBeEnabled();
      expect(screen.getByRole("button", { name: /Gửi mã OTP/i })).toBeEnabled();
    });

    expect(screen.getByRole("button", { name: /Nhập từ Excel/i })).toBeDisabled();
    expect(screen.getByDisplayValue("Trần Văn B")).toBeInTheDocument();

    const saved = JSON.parse(window.localStorage.getItem(PARTNER_DRAFT_STORAGE_KEY));
    expect(saved.verificationToken).toBe("");
    expect(saved.form.representativeName).toBe("Trần Văn B");
  });
});
