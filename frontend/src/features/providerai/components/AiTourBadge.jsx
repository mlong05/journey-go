"use client";

import React from "react";
import { Sparkles } from "lucide-react";

/** Nhãn nhận diện các tour được tạo bằng Trợ lý AI. */
export default function AiTourBadge({ className = "", compact = false }) {
  return (
    <span
      title="Tour được khởi tạo bởi Trợ lý AI"
      className={`inline-flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50 font-bold text-violet-700 shrink-0 ${
        compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]"
      } ${className}`}
    >
      <Sparkles size={compact ? 10 : 11} className="text-violet-600 shrink-0" />
      <span>AI</span>
    </span>
  );
}
