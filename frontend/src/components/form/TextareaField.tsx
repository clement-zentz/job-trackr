// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/components/form/TextareaField.tsx

import {
  fieldClassName,
  fieldWrapperClassName,
  labelClassName,
} from "./formStyles";

type TextareaFieldProps = {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
};

export function TextareaField({
  id,
  label,
  value,
  placeholder,
  error,
  disabled = false,
  onChange,
}: TextareaFieldProps) {
  return (
    <div className={fieldWrapperClassName}>
      <label htmlFor={id} className={labelClassName}>
        {label}
      </label>
      <textarea
        id={id}
        className={`${fieldClassName} min-h-32 resize-y`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        disabled={disabled}
      />
      {error && (
        <p id={`${id}-error`} className="text-sm text-rose-800">
          {error}
        </p>
      )}
    </div>
  );
}
