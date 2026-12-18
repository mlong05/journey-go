import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

let mockToken = "valid-token-123";
const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => "/activate",
  useSearchParams: () => new URLSearchParams(mockToken ? `token=${mockToken}` : ""),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>
  ),
}));

vi.mock("@/components/brand/BrandLogo", () => ({
  default: () => <div data-testid="brand-logo">JourneyGo</div>,
}));

vi.mock("@/components/common/LanguageSwitcher", () => ({
  default: () => <div />,
}));

vi.mock("@/features/partnerapplication/services/partnerApplicationService", () => ({
  checkActivationToken: vi.fn(),
  activateAccount: vi.fn(),
}));

const ActivatePage = (await import("@/app/activate/page")).default;
const {
  checkActivationToken,
  activateAccount,
} = await import("@/features/partnerapplication/services/partnerApplicationService");

describe("ActivatePage", () => {
  beforeEach(() => {
    mockToken = "valid-token-123";
    checkActivationToken.mockResolvedValue({ valid: true });
    activateAccount.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("báo lỗi ngay khi nhập mật khẩu xác nhận không khớp và tắt lỗi khi khớp", async () => {
    const user = userEvent.setup();
    render(<ActivatePage />);

    const newPwd = await screen.findByLabelText(/Mật khẩu mới/i);
    const confirmPwd = screen.getByLabelText(/Xác nhận mật khẩu/i);

    await user.type(newPwd, "MatKhau123");
    await user.type(confirmPwd, "MatKhau999");

    // Cảnh báo khớp mật khẩu phải xuất hiện ngay lập tức mà chưa cần bấm submit
    expect(screen.getByRole("alert")).toHaveTextContent(/Mật khẩu xác nhận không khớp/i);
    expect(screen.getByRole("button", { name: /Thiết lập mật khẩu/i })).toBeDisabled();

    await user.clear(confirmPwd);
    await user.type(confirmPwd, "MatKhau123");

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText(/Mật khẩu xác nhận khớp/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Thiết lập mật khẩu/i })).toBeEnabled();
  });

  it("cho phép bấm nút con mắt để hiện/ẩn cả hai ô mật khẩu", async () => {
    const user = userEvent.setup();
    render(<ActivatePage />);

    const newPwd = await screen.findByLabelText(/Mật khẩu mới/i);
    const confirmPwd = screen.getByLabelText(/Xác nhận mật khẩu/i);

    expect(newPwd).toHaveAttribute("type", "password");
    expect(confirmPwd).toHaveAttribute("type", "password");

    const showButtons = screen.getAllByRole("button", { name: /Hiện mật khẩu/i });
    expect(showButtons).toHaveLength(2);

    await user.click(showButtons[0]);
    expect(newPwd).toHaveAttribute("type", "text");
    expect(confirmPwd).toHaveAttribute("type", "password");

    await user.click(showButtons[1]);
    expect(confirmPwd).toHaveAttribute("type", "text");

    const hideButtons = screen.getAllByRole("button", { name: /Ẩn mật khẩu/i });
    await user.click(hideButtons[0]);
    expect(newPwd).toHaveAttribute("type", "password");
  });

  it("hiển thị đúng nút 'Đăng nhập' (không phải key lỗi) ở màn link lỗi và màn thành công", async () => {
    const user = userEvent.setup();
    mockToken = "";
    const { unmount } = render(<ActivatePage />);

    expect(screen.getByRole("button", { name: /^Đăng nhập$/i })).toBeInTheDocument();
    expect(screen.queryByText("auth.login.submit")).not.toBeInTheDocument();
    unmount();

    mockToken = "valid-token-123";
    render(<ActivatePage />);

    const newPwd = await screen.findByLabelText(/Mật khẩu mới/i);
    const confirmPwd = screen.getByLabelText(/Xác nhận mật khẩu/i);
    await user.type(newPwd, "MatKhau123");
    await user.type(confirmPwd, "MatKhau123");
    await user.click(screen.getByRole("button", { name: /Thiết lập mật khẩu/i }));

    await waitFor(() => {
      expect(screen.getByText(/Thiết lập mật khẩu thành công/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /^Đăng nhập$/i })).toBeInTheDocument();
    expect(screen.queryByText("auth.login.submit")).not.toBeInTheDocument();
  });
});
