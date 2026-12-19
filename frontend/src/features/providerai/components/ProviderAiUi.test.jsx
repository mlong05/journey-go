import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ProviderAiProvider, useProviderAi } from "../context/ProviderAiContext";
import ProviderAiFloatingWidget from "./ProviderAiFloatingWidget";
import ProviderAiSettingsScreen from "./ProviderAiSettingsScreen";

const pushMock = vi.fn();
let pathnameMock = "/provider";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, prefetch: vi.fn() }),
  usePathname: () => pathnameMock,
}));

vi.mock("@/components/ui/ConfirmDialog", () => ({
  useConfirm: () => ({
    confirm: vi.fn().mockResolvedValue(true),
    confirmDialog: null,
  }),
}));

describe("providerai — UI components", () => {
  beforeEach(() => {
    window.localStorage.clear();
    pushMock.mockReset();
    pathnameMock = "/provider";
  });

  it("lưu Gemini API Key vào localStorage từ trang Cấu hình AI", async () => {
    render(
      <ProviderAiProvider userId={77} userName="Đối tác A">
        <ProviderAiSettingsScreen />
      </ProviderAiProvider>,
    );

    const input = await screen.findByLabelText(/Google Gemini API Key/i);
    fireEvent.change(input, { target: { value: "AIzaSy-test-key-77" } });
    fireEvent.click(screen.getByRole("button", { name: /Lưu cấu hình/i }));

    await waitFor(() => {
      const raw = window.localStorage.getItem("jg_provider_ai_config_v1_77");
      expect(raw).toBeTruthy();
      expect(JSON.parse(raw).apiKey).toBe("AIzaSy-test-key-77");
    });
    expect(screen.getByText(/Đã cấu hình API Key/i)).toBeInTheDocument();
  });

  it("mở thẻ gợi ý nhanh và điều hướng sang tab Tài chính & Doanh thu khi bấm", async () => {
    render(
      <ProviderAiProvider userId={77} userName="Đối tác A">
        <ProviderAiFloatingWidget />
      </ProviderAiProvider>,
    );

    const fab = await screen.findByRole("button", { name: /Mở Trợ lý AI Đối tác/i });
    fireEvent.click(fab);
    expect(screen.getByText("Tạo tour bằng AI")).toBeInTheDocument();
    expect(screen.getByText("Hỗ trợ khách hàng")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Tài chính & Doanh thu"));
    expect(pushMock).toHaveBeenCalledWith("/provider/finance");
  });

  it("bấm Tạo tour bằng AI thì vừa mở khung chat vừa chuyển sang tab Quản lý Tour", async () => {
    render(
      <ProviderAiProvider userId={77} userName="Đối tác A">
        <ProviderAiFloatingWidget />
      </ProviderAiProvider>,
    );

    const fab = await screen.findByRole("button", { name: /Mở Trợ lý AI Đối tác/i });
    fireEvent.click(fab);
    fireEvent.click(screen.getByText("Tạo tour bằng AI"));

    expect(pushMock).toHaveBeenCalledWith("/provider/tours");
    expect(screen.getByRole("region", { name: /Trợ lý AI Đối tác/i })).toBeInTheDocument();
  });

  it("đang ở trong chi tiết tour: bấm Tạo tour bằng AI không chuyển trang", async () => {
    pathnameMock = "/provider/tours/42/edit";
    render(
      <ProviderAiProvider userId={77} userName="Đối tác A">
        <ProviderAiFloatingWidget />
      </ProviderAiProvider>,
    );

    const fab = await screen.findByRole("button", { name: /Mở Trợ lý AI Đối tác/i });
    fireEvent.click(fab);
    fireEvent.click(screen.getByText("Tạo tour bằng AI"));

    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.getByRole("region", { name: /Trợ lý AI Đối tác/i })).toBeInTheDocument();
  });

  it("đang ở danh sách tour: bấm Tạo tour bằng AI không chuyển trang", async () => {
    pathnameMock = "/provider/tours";
    render(
      <ProviderAiProvider userId={77} userName="Đối tác A">
        <ProviderAiFloatingWidget />
      </ProviderAiProvider>,
    );

    const fab = await screen.findByRole("button", { name: /Mở Trợ lý AI Đối tác/i });
    fireEvent.click(fab);
    fireEvent.click(screen.getByText("Tạo tour bằng AI"));

    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.getByRole("region", { name: /Trợ lý AI Đối tác/i })).toBeInTheDocument();
  });

  it("đang trong chi tiết tour: chat yêu cầu tạo tour mới thì hiện thẻ xác nhận thay vì trả lời suông", async () => {
    pathnameMock = "/provider/tours/865/edit";
    const activeTour = {
      tourId: 865,
      title: "Hành trình di sản Cố đô và tinh hoa nghề nghiệp Tràng An",
      status: "DRAFT",
      stops: [],
      itinerary: [],
    };
    function OpenTour() {
      const ai = useProviderAi();
      React.useEffect(() => {
        ai.registerActiveTour(activeTour, "BASIC_INFO", null);
      }, []); // eslint-disable-line react-hooks/exhaustive-deps
      return null;
    }

    render(
      <ProviderAiProvider userId={77} userName="Đối tác A">
        <OpenTour />
        <ProviderAiFloatingWidget />
      </ProviderAiProvider>,
    );

    const fab = await screen.findByRole("button", { name: /Mở Trợ lý AI Đối tác/i });
    fireEvent.click(fab);
    fireEvent.click(fab);

    const textarea = await screen.findByPlaceholderText(/Hỏi AI góp ý nội dung tour đang xem/i);
    fireEvent.change(textarea, { target: { value: "tạo thêm tour đi Nghệ An 2 ngày 1 đêm" } });
    fireEvent.click(screen.getByRole("button", { name: /Gửi cho AI/i }));

    expect(await screen.findByRole("button", { name: /Tạo bản nháp tour ngay/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Tạo bản nháp tour ngay/i }));

    // Sau khi xác nhận: mở phiên chat mới (không còn tin nhắn cũ của phiên trước)
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Tạo bản nháp tour ngay/i })).not.toBeInTheDocument();
    });
  });
});
