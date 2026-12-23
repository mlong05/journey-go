import React from "react";
import { describe, expect, it, beforeEach, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ModeratorAiSettingsScreen from "./ModeratorAiSettingsScreen";
import ModeratorAiReviewDrawer from "./ModeratorAiReviewDrawer";
import {
  saveModeratorAiConfig,
  loadModeratorAiConfig,
  loadModeratorRubric,
  loadModeratorTourChat,
  saveModeratorTourChat,
} from "../services/moderatorAiStorage";
import { DEFAULT_MODERATION_RUBRIC } from "../constants";
import * as geminiClient from "@/features/providerai/services/geminiClient";

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));

vi.mock("@/features/auth", () => ({
  useAuth: () => ({ user: { id: 88, fullName: "Kiểm duyệt viên A" } }),
}));

const SAMPLE_TOUR = {
  tourId: 404,
  title: "Hành trình phố cổ Hội An",
  status: "PENDING_REVIEW",
  updatedAt: "2026-12-23T10:00:00Z",
  tourFormat: "DAY_TRIP",
  durationMinutes: 360,
  region: { name: "Miền Trung" },
  theme: { name: "Di sản" },
  description: "Hành trình tìm hiểu phố cổ và nghề làm đèn lồng truyền thống.",
  highlights: ["Làm đèn lồng", "Thăm Chùa Cầu", "Thưởng thức cao lầu"],
  prices: [{ guestType: "ADULT", label: "Người lớn", price: 950000 }],
  stops: [
    {
      id: 701,
      name: "Chùa Cầu Hội An",
      shortDescription: "Biểu tượng kiến trúc phố cổ.",
      culturalContent: "Xây dựng từ đầu thế kỷ 17.",
      latitude: 15.8772,
      longitude: 108.3261,
      quiz: [{ content: "Chùa Cầu xây thế kỷ nào?", answers: [{ content: "17", correct: true }] }],
      experiences: [{ activityName: "Làm đèn lồng", checkpointLatitude: 15.8774, checkpointLongitude: 108.3263 }],
    },
  ],
  itinerary: [{ title: "Trong ngày", mainActivity: "Phố cổ", content: "**08:00** Đón khách" }],
  departureTime: "08:00",
  meetingPoint: "Cổng Chùa Cầu",
  departureDates: ["2027-02-10"],
};

const MOCK_PRECHECK_JSON = {
  overallSummary: "Tour có tính bản địa tốt nhưng cần bổ sung giải thích câu đố và làm rõ điểm tập trung.",
  recommendedDecision: "REQUEST_CHANGES",
  criteriaAssessment: [
    { key: "interactive", status: "PASS", reason: "Có trải nghiệm làm đèn lồng.", evidence: "Điểm 1" },
    { key: "localExpertise", status: "PASS", reason: "Thông tin lịch sử chính xác.", evidence: "Chùa Cầu" },
    { key: "storytelling", status: "PASS", reason: "Chủ đề sắc nét.", evidence: "Hành trình phố cổ" },
    { key: "culturalRatio", status: "PASS", reason: "Hơn 80% hoạt động văn hóa." },
    { key: "authenticMedia", status: "WARN", reason: "Cần rà lại ảnh thực tế." },
  ],
  flaggedIssues: [
    {
      step: "STOPS",
      stopIndex: 0,
      field: "quiz[0]",
      severity: "MEDIUM",
      issueSummary: "Câu đố chưa có giải thích",
      suggestedNote: "Vui lòng bổ sung giải thích ngắn cho đáp án đúng của câu đố 1 tại Chùa Cầu.",
    },
    {
      step: "SCHEDULE",
      stopIndex: -1,
      field: "departureInfo",
      severity: "LOW",
      issueSummary: "Điểm tập trung cần rõ hơn",
      suggestedNote: "Ghi rõ địa chỉ số nhà cụ thể quanh khu vực Cổng Chùa Cầu để khách dễ tìm.",
    },
  ],
  suggestedGeneralNote: "Tour có nội dung văn hóa tốt, đối tác vui lòng hoàn thiện 2 ghi chú nhỏ để được duyệt ngay.",
  suggestedRejectionReasons: [],
};

describe("moderatorai — ModeratorAiSettingsScreen UI", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("happy case: lưu Gemini API Key vào localStorage và hiển thị trạng thái đã cấu hình", async () => {
    render(<ModeratorAiSettingsScreen />);
    const input = await screen.findByLabelText(/Google Gemini API Key/i);
    fireEvent.change(input, { target: { value: "AIzaSy-mod-happy-key" } });
    fireEvent.click(screen.getByRole("button", { name: /Lưu cấu hình/i }));

    await waitFor(() => {
      expect(loadModeratorAiConfig(88).apiKey).toBe("AIzaSy-mod-happy-key");
      expect(screen.getByText(/Đã cấu hình API Key/i)).toBeTruthy();
    });
  });

  it("unhappy case: chặn lưu bộ quy tắc thiếu 5 tiêu chí bắt buộc và cho phép chèn nhanh để lưu hợp lệ", async () => {
    render(<ModeratorAiSettingsScreen />);
    const editor = await screen.findByLabelText(/Nội dung tiêu chuẩn AI dùng để đánh giá tour/i);
    fireEvent.change(editor, {
      target: { value: "Quy tắc kiểm duyệt riêng chỉ kiểm tra giá vé và ngày khởi hành, độ dài đủ trên 80 ký tự nhưng thiếu tiêu chí cốt lõi." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Lưu bộ quy tắc/i }));

    expect(await screen.findByText(/thiếu 5\/5 tiêu chí bắt buộc/i)).toBeTruthy();
    expect(loadModeratorRubric(88).isCustom).toBe(false);

    // Bấm chèn nhanh 5 tiêu chí bắt buộc -> lưu thành công
    fireEvent.click(screen.getByRole("button", { name: /\+ Chèn nhanh 5 tiêu chí bắt buộc/i }));
    fireEvent.click(screen.getByRole("button", { name: /Lưu bộ quy tắc/i }));

    await waitFor(() => {
      expect(loadModeratorRubric(88).isCustom).toBe(true);
      expect(loadModeratorRubric(88).content).toContain("Tính tương tác");
    });
  });

  it("unhappy case: chặn tải lên file sai định dạng (.pdf)", async () => {
    const { container } = render(<ModeratorAiSettingsScreen />);
    const fileInput = container.querySelector('input[type="file"]');
    const badFile = new File(["%PDF-1.4 binary"], "rules.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [badFile] } });

    expect(await screen.findByText(/Chỉ hỗ trợ file văn bản chuẩn \.md hoặc \.txt/i)).toBeTruthy();
  });

  it("happy case: tải lên file quy tắc .md hợp lệ sẽ nạp và lưu ngay vào localStorage", async () => {
    const { container } = render(<ModeratorAiSettingsScreen />);
    const fileInput = container.querySelector('input[type="file"]');
    const validText = `${DEFAULT_MODERATION_RUBRIC}\n## VI. BỔ SUNG RIÊNG\n- Kiểm tra kỹ giờ đón khách.`;
    const goodFile = new File([validText], "custom-rubric.md", { type: "text/markdown" });
    goodFile.text = async () => validText;

    fireEvent.change(fileInput, { target: { files: [goodFile] } });

    await waitFor(() => {
      const saved = loadModeratorRubric(88);
      expect(saved.isCustom).toBe(true);
      expect(saved.fileName).toBe("custom-rubric.md");
      expect(saved.content).toContain("Kiểm tra kỹ giờ đón khách");
    });
  });
});

describe("moderatorai — ModeratorAiReviewDrawer UI", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("unhappy case: chưa có API Key thì khóa nút chạy và hiện cảnh báo dẫn sang Cấu hình AI", async () => {
    render(
      <ModeratorAiReviewDrawer
        open
        onClose={() => {}}
        tour={SAMPLE_TOUR}
        canEdit
      />,
    );

    expect(await screen.findByText(/Cần nhập Gemini API Key/i)).toBeTruthy();
    const runBtn = screen.getByRole("button", { name: /Bắt đầu kiểm duyệt bằng AI/i });
    expect(runBtn.disabled).toBe(true);
  });

  it("happy case: chạy tiền kiểm, áp dụng 5 tiêu chí, gắn cờ, nhảy vị trí, điền ghi chú chung và chat lưu localStorage", async () => {
    saveModeratorAiConfig(88, { apiKey: "AIzaSy-mod-valid", model: "gemini-3.5-flash-lite" });
    vi.spyOn(geminiClient, "callGemini")
      .mockResolvedValueOnce({ json: MOCK_PRECHECK_JSON, text: JSON.stringify(MOCK_PRECHECK_JSON) })
      .mockResolvedValueOnce({ text: "Ảnh **Chùa Cầu** khớp hoàn toàn với địa danh.", json: null });

    const onApplyCriteria = vi.fn();
    const onAddFlagNote = vi.fn();
    const onJumpToIssue = vi.fn();
    const onApplyGeneralNote = vi.fn();

    render(
      <ModeratorAiReviewDrawer
        open
        onClose={() => {}}
        tour={SAMPLE_TOUR}
        canEdit
        existingNotes={[]}
        onApplyCriteria={onApplyCriteria}
        onAddFlagNote={onAddFlagNote}
        onJumpToIssue={onJumpToIssue}
        onApplyGeneralNote={onApplyGeneralNote}
      />,
    );

    const runBtn = await screen.findByRole("button", { name: /Bắt đầu kiểm duyệt bằng AI/i });
    await waitFor(() => expect(runBtn.disabled).toBe(false));
    fireEvent.click(runBtn);

    expect(await screen.findByText(/Đề xuất: Yêu cầu chỉnh sửa/i)).toBeTruthy();
    expect(screen.getByText(/Câu đố chưa có giải thích/i)).toBeTruthy();

    // Áp dụng 5 tiêu chí
    fireEvent.click(screen.getByRole("button", { name: /Áp dụng tích tiêu chí/i }));
    expect(onApplyCriteria).toHaveBeenCalledWith({
      interactive: true,
      localExpertise: true,
      storytelling: true,
      culturalRatio: true,
      authenticMedia: false,
    });

    // Điền ghi chú chung
    fireEvent.click(screen.getByRole("button", { name: /Điền vào Ghi chú chung/i }));
    expect(onApplyGeneralNote).toHaveBeenCalledWith(MOCK_PRECHECK_JSON.suggestedGeneralNote);

    // Nhảy tới vị trí & Gắn tất cả cờ
    fireEvent.click(screen.getAllByRole("button", { name: /Nhảy tới vị trí/i })[0]);
    expect(onJumpToIssue).toHaveBeenCalledWith(expect.objectContaining({ step: "STOPS", stopId: 701, field: "quiz[0]" }));

    fireEvent.click(screen.getByRole("button", { name: /Gắn tất cả \(2\)/i }));
    expect(onAddFlagNote).toHaveBeenCalledTimes(2);

    // Chat hỏi thêm -> không dính ký tự ** thô & lưu vào localStorage
    const chatBox = screen.getByPlaceholderText(/Viết lại ghi chú Điểm 1/i);
    fireEvent.change(chatBox, { target: { value: "Kiểm tra ảnh giúp tôi" } });
    fireEvent.click(screen.getByRole("button", { name: /Gửi câu hỏi cho AI/i }));

    await waitFor(() => {
      const strong = screen.getByText("Chùa Cầu");
      expect(strong.tagName).toBe("STRONG");
      expect(loadModeratorTourChat(88, 404)).toHaveLength(2);
    });
  });

  it("unhappy case: chế độ chỉ đọc (canEdit=false) ẩn toàn bộ nút áp dụng/gắn cờ và báo lỗi khi Gemini thất bại", async () => {
    saveModeratorAiConfig(88, { apiKey: "AIzaSy-mod-valid", model: "gemini-3.5-flash-lite" });
    vi.spyOn(geminiClient, "callGemini").mockRejectedValueOnce(new Error("Gemini tạm quá tải (503)"));

    render(
      <ModeratorAiReviewDrawer
        open
        onClose={() => {}}
        tour={{ ...SAMPLE_TOUR, status: "PUBLISHED" }}
        canEdit={false}
      />,
    );

    expect(await screen.findByText(/chế độ chỉ đọc/i)).toBeTruthy();
    const runBtn = screen.getByRole("button", { name: /Bắt đầu kiểm duyệt bằng AI/i });
    await waitFor(() => expect(runBtn.disabled).toBe(false));
    fireEvent.click(runBtn);

    expect(await screen.findByText(/Gemini tạm quá tải \(503\)/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Áp dụng tích tiêu chí/i })).toBeNull();
  });

  it("unhappy case: bấm nút Dừng khi đang tiền kiểm hủy request sạch không hiện lỗi đỏ", async () => {
    saveModeratorAiConfig(88, { apiKey: "AIzaSy-mod-valid", model: "gemini-3.5-flash-lite" });
    vi.spyOn(geminiClient, "callGemini").mockImplementation(
      ({ signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      }),
    );

    render(<ModeratorAiReviewDrawer open onClose={() => {}} tour={SAMPLE_TOUR} canEdit />);
    const runBtn = await screen.findByRole("button", { name: /Bắt đầu kiểm duyệt bằng AI/i });
    await waitFor(() => expect(runBtn.disabled).toBe(false));
    fireEvent.click(runBtn);

    const stopBtn = await screen.findByRole("button", { name: /Dừng/i });
    fireEvent.click(stopBtn);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Dừng/i })).toBeNull();
      expect(screen.queryByText(/Không thể hoàn tất/i)).toBeNull();
    });
  });

  it("happy + unhappy case: chống gắn trùng cờ, hỗ trợ đề xuất REJECT và xác nhận 2 bước khi xóa chat", async () => {
    saveModeratorAiConfig(88, { apiKey: "AIzaSy-mod-valid", model: "gemini-3.5-flash-lite" });
    saveModeratorTourChat(88, 404, [
      { id: "old-1", role: "USER", content: "Hỏi cũ", createdAt: "2026-12-23T12:00:00Z" },
    ]);

    const rejectJson = {
      ...MOCK_PRECHECK_JSON,
      recommendedDecision: "REJECT",
      suggestedRejectionReasons: ["INACCURATE_INFORMATION", "INVALID_ITINERARY"],
    };
    vi.spyOn(geminiClient, "callGemini").mockResolvedValueOnce({ json: rejectJson, text: JSON.stringify(rejectJson) });

    const onAddFlagNote = vi.fn();
    const onApplyRejectionReasons = vi.fn();

    // Cờ #1 đã tồn tại sẵn trong existingNotes -> phải hiện "Đã gắn cờ" và chỉ còn 1 cờ chưa gắn
    const existingNotes = [{
      step: "STOPS",
      stopId: 701,
      field: "quiz[0]",
      note: MOCK_PRECHECK_JSON.flaggedIssues[0].suggestedNote,
    }];

    render(
      <ModeratorAiReviewDrawer
        open
        onClose={() => {}}
        tour={SAMPLE_TOUR}
        canEdit
        existingNotes={existingNotes}
        onAddFlagNote={onAddFlagNote}
        onApplyRejectionReasons={onApplyRejectionReasons}
      />,
    );

    const runBtn = await screen.findByRole("button", { name: /Bắt đầu kiểm duyệt bằng AI/i });
    await waitFor(() => expect(runBtn.disabled).toBe(false));
    fireEvent.click(runBtn);

    expect(await screen.findByText(/Đề xuất: Từ chối tour/i)).toBeTruthy();
    expect(screen.getByText(/Đã gắn cờ/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Chọn sẵn lý do từ chối/i }));
    expect(onApplyRejectionReasons).toHaveBeenCalledWith(["INACCURATE_INFORMATION", "INVALID_ITINERARY"]);

    fireEvent.click(screen.getByRole("button", { name: /Gắn tất cả \(1\)/i }));
    expect(onAddFlagNote).toHaveBeenCalledTimes(1);

    // Xóa chat phải qua 2 bước xác nhận (bấm Xóa chat -> chưa xóa ngay -> bấm Xóa mới xóa)
    fireEvent.click(screen.getByRole("button", { name: /Xóa chat/i }));
    expect(loadModeratorTourChat(88, 404)).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /^Xóa$/i }));
    await waitFor(() => {
      expect(loadModeratorTourChat(88, 404)).toHaveLength(0);
    });
  });

  it("happy case: chuyển sang tour khác tự nạp đúng lịch sử chat của tour mới và reset trạng thái cũ", async () => {
    saveModeratorAiConfig(88, { apiKey: "AIzaSy-mod-valid", model: "gemini-3.5-flash-lite" });
    saveModeratorTourChat(88, 404, [{ id: "a1", role: "USER", content: "Tin nhắn Tour 404", createdAt: "2026-12-23T12:00:00Z" }]);
    saveModeratorTourChat(88, 505, [{ id: "b1", role: "USER", content: "Tin nhắn Tour 505", createdAt: "2026-12-23T12:05:00Z" }]);

    const { rerender } = render(
      <ModeratorAiReviewDrawer open onClose={() => {}} tour={SAMPLE_TOUR} canEdit />,
    );
    expect(await screen.findByText("Tin nhắn Tour 404")).toBeTruthy();

    rerender(
      <ModeratorAiReviewDrawer open onClose={() => {}} tour={{ ...SAMPLE_TOUR, tourId: 505, title: "Tour 505" }} canEdit />,
    );
    expect(await screen.findByText("Tin nhắn Tour 505")).toBeTruthy();
    expect(screen.queryByText("Tin nhắn Tour 404")).toBeNull();
  });
});
