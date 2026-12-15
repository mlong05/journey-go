"use client";

import { useState } from "react";
import { Loader2, Trash2, Upload, X } from "lucide-react";
import {
  ACHIEVEMENT_CATEGORIES,
  ACHIEVEMENT_TIERS,
  updateAdminAchievement,
} from "../services/achievementAdminService";
import { uploadBadgeIcon } from "../services/badgeService";
import BadgeThumbnail from "./BadgeThumbnail";

export default function AchievementFormModal({
  initialData,
  onClose,
  onSaved,
  showToast,
}) {
  const [form, setForm] = useState(() => ({
    pointsReward: String(initialData?.pointsReward ?? 0),
    badgeIcon: initialData?.badgeIcon ?? "",
  }));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const set = (key, val) => setForm((prev) => ({ ...prev, [key]: val }));

  const handleUploadIcon = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("Vui lòng chọn tệp hình ảnh (JPG, PNG, WebP…).", "error");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast("Kích thước ảnh tối đa 5MB.", "error");
      return;
    }
    setUploading(true);
    try {
      const url = await uploadBadgeIcon(file);
      set("badgeIcon", url);
      showToast("Đã tải ảnh thành tựu lên thành công.", "success");
    } catch (err) {
      showToast(err?.message || "Không thể tải ảnh lên.", "error");
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const rawPoints = String(form.pointsReward ?? "").trim();
    const pointsReward = Number(rawPoints);
    const badgeIcon = form.badgeIcon.trim();

    if (!rawPoints || !Number.isInteger(pointsReward) || pointsReward < 0) {
      showToast("Điểm Journey Points phải là số nguyên không âm.", "error");
      return;
    }
    if (badgeIcon && !/^https:\/\/\S+$/i.test(badgeIcon)) {
      showToast("Ảnh thành tựu phải là URL hợp lệ bắt đầu bằng https://.", "error");
      return;
    }

    const payload = {
      code: initialData.code,
      name: initialData.name,
      description: initialData.description,
      category: initialData.category,
      tier: initialData.tier,
      targetValue: initialData.targetValue,
      pointsReward,
      badgeName: initialData.badgeName ?? null,
      badgeIcon: form.badgeIcon.trim(),
      badgeId: initialData.badgeId ?? null,
      active: Boolean(initialData.active),
    };

    setSaving(true);
    try {
      await updateAdminAchievement(initialData.id, payload);
      showToast("Đã cập nhật điểm thưởng và ảnh thành tựu.", "success");
      onSaved();
    } catch (err) {
      showToast(err?.message || "Không thể cập nhật thành tựu.", "error");
    } finally {
      setSaving(false);
    }
  };

  const categoryMeta = ACHIEVEMENT_CATEGORIES[initialData?.category];
  const tierMeta = ACHIEVEMENT_TIERS[initialData?.tier];
  const unit = categoryMeta?.unit || "mốc";

  const inputCls =
    "w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none transition focus:border-slate-400 focus:bg-white focus:ring-4 focus:ring-slate-200/60";
  const labelCls = "block text-xs font-semibold text-slate-700 mb-1";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Chỉnh sửa thành tựu
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Cập nhật số điểm Journey Points nhận được và URL ảnh đại diện của thành tựu.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="cursor-pointer rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-5 overflow-y-auto p-6">
          {/* Thông tin cố định (chỉ đọc) */}
          <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-sky-50 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-700">
                {initialData?.code}
              </span>
              {categoryMeta && (
                <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${categoryMeta.badgeCls}`}>
                  {categoryMeta.label}
                </span>
              )}
              {tierMeta && (
                <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${tierMeta.badgeCls}`}>
                  Cấp {tierMeta.label}
                </span>
              )}
              <span className="ml-auto text-xs font-semibold text-slate-500 tabular-nums">
                Mục tiêu: {Number(initialData?.targetValue ?? 1).toLocaleString("vi-VN")} {unit}
              </span>
            </div>
            <p className="text-sm font-bold text-slate-900">{initialData?.name}</p>
            {initialData?.description && (
              <p className="text-xs leading-relaxed text-slate-500">{initialData.description}</p>
            )}
          </div>

          {/* 2 trường được phép sửa */}
          <label className="block">
            <span className={labelCls}>
              Điểm Journey Points nhận được <span className="text-rose-500">*</span>
            </span>
            <input
              type="number"
              min={0}
              value={form.pointsReward}
              onChange={(e) => set("pointsReward", e.target.value)}
              className={inputCls}
            />
          </label>

          <div className="space-y-2">
            <span className={labelCls}>URL ảnh thành tựu</span>
            <div className="flex flex-wrap items-start gap-3">
              <BadgeThumbnail
                key={form.badgeIcon}
                src={form.badgeIcon}
                alt={initialData?.name}
                className="h-14 w-14 rounded-xl"
                iconSize={24}
              />
              <div className="min-w-0 flex-1 space-y-2">
                <input
                  value={form.badgeIcon}
                  onChange={(e) => set("badgeIcon", e.target.value)}
                  placeholder="https://... hoặc tải ảnh lên bên dưới"
                  maxLength={500}
                  className={inputCls}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50">
                    {uploading ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Upload size={13} />
                    )}
                    <span>{uploading ? "Đang tải..." : "Tải ảnh lên"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploading}
                      onChange={handleUploadIcon}
                      className="hidden"
                    />
                  </label>
                  {form.badgeIcon && (
                    <button
                      type="button"
                      onClick={() => set("badgeIcon", "")}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-100"
                    >
                      <Trash2 size={12} />
                      Xóa ảnh
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving || uploading}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-sky-600 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-700 disabled:opacity-50"
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              Lưu thay đổi
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
