"use client";

import { useState } from "react";
import type { ShippingInfo } from "@/types/order";

interface ShippingFormProps {
  onChange: (data: ShippingInfo, isValid: boolean) => void;
}

const PHONE_REGEX = /^010-\d{4}-\d{4}$/;

export default function ShippingForm({ onChange }: ShippingFormProps) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");

  const [errors, setErrors] = useState<{
    name?: string;
    phone?: string;
    address?: string;
  }>({});

  function validate(field: "name" | "phone" | "address", value: string) {
    if (field === "name" && !value.trim()) {
      return "이름을 입력해주세요.";
    }
    if (field === "phone") {
      if (!value.trim()) return "연락처를 입력해주세요.";
      if (!PHONE_REGEX.test(value))
        return "010-0000-0000 형식으로 입력해주세요.";
    }
    if (field === "address" && !value.trim()) {
      return "배송지를 입력해주세요.";
    }
    return undefined;
  }

  function handleBlur(field: "name" | "phone" | "address", value: string) {
    const error = validate(field, value);
    setErrors((prev) => ({ ...prev, [field]: error }));
  }

  function handleChange(field: "name" | "phone" | "address", value: string) {
    const nextName = field === "name" ? value : name;
    const nextPhone = field === "phone" ? value : phone;
    const nextAddress = field === "address" ? value : address;

    if (field === "name") setName(value);
    if (field === "phone") setPhone(value);
    if (field === "address") setAddress(value);

    // 오류가 표시 중이면 실시간 재검증
    if (errors[field]) {
      const error = validate(field, value);
      setErrors((prev) => ({ ...prev, [field]: error }));
    }

    const isValid =
      !!nextName.trim() &&
      PHONE_REGEX.test(nextPhone) &&
      !!nextAddress.trim();

    onChange(
      { name: nextName, phone: nextPhone, address: nextAddress },
      isValid
    );
  }

  return (
    <fieldset className="mb-6">
      <legend className="text-lg font-bold mb-4">배송 정보</legend>

      {/* 이름 */}
      <div className="mb-4">
        <label htmlFor="shipping-name" className="block text-sm font-medium mb-1">
          이름 <span className="text-red-500">*</span>
        </label>
        <input
          id="shipping-name"
          type="text"
          aria-label="이름"
          value={name}
          onChange={(e) => handleChange("name", e.target.value)}
          onBlur={(e) => handleBlur("name", e.target.value)}
          className={[
            "w-full border rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500",
            errors.name ? "border-red-500" : "border-gray-300",
          ].join(" ")}
        />
        {errors.name && (
          <p role="alert" className="text-red-500 text-sm mt-1">
            {errors.name}
          </p>
        )}
      </div>

      {/* 연락처 */}
      <div className="mb-4">
        <label htmlFor="shipping-phone" className="block text-sm font-medium mb-1">
          연락처 <span className="text-red-500">*</span>
        </label>
        <input
          id="shipping-phone"
          type="tel"
          aria-label="연락처"
          placeholder="010-0000-0000"
          value={phone}
          onChange={(e) => handleChange("phone", e.target.value)}
          onBlur={(e) => handleBlur("phone", e.target.value)}
          className={[
            "w-full border rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500",
            errors.phone ? "border-red-500" : "border-gray-300",
          ].join(" ")}
        />
        {errors.phone && (
          <p role="alert" className="text-sm mt-1 text-red-500">
            {errors.phone}
          </p>
        )}
      </div>

      {/* 배송지 */}
      <div className="mb-4">
        <label htmlFor="shipping-address" className="block text-sm font-medium mb-1">
          배송지 <span className="text-red-500">*</span>
        </label>
        <input
          id="shipping-address"
          type="text"
          aria-label="배송지"
          value={address}
          onChange={(e) => handleChange("address", e.target.value)}
          onBlur={(e) => handleBlur("address", e.target.value)}
          className={[
            "w-full border rounded px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500",
            errors.address ? "border-red-500" : "border-gray-300",
          ].join(" ")}
        />
        {errors.address && (
          <p role="alert" className="text-sm mt-1 text-red-500">
            {errors.address}
          </p>
        )}
      </div>
    </fieldset>
  );
}
