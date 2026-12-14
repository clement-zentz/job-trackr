// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/components/form/SelectField.tsx

import {
  fieldClassName,
  fieldWrapperClassName,
  labelClassName,
} from "./formStyles";

type SelectOption<T extends string> = {
  value: T;
  label: string;
};

export type SelectFieldProps<T extends string> = {
  id: string;
  label: string;
  value: "" | T;
  placeholder?: string;
  options: readonly SelectOption<T>[];
  error?: string;
  disabled?: boolean;
  onChange: (value: "" | T) => void;
};

export function SelectField<T extends string>({
  id,
  label,
  value,
  placeholder,
  options,
  error,
  disabled = false,
  onChange,
}: SelectFieldProps<T>) {
  return (
    <div className={fieldWrapperClassName}>
      <label htmlFor={id} className={labelClassName}>
        {label}
      </label>

      <select
        id={id}
        className={fieldClassName}
        value={value}
        onChange={(event) => onChange(event.target.value as "" | T)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        disabled={disabled}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}

        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error && (
        <p id={`${id}-error`} className="text-sm text-rose-800">
          {error}
        </p>
      )}
    </div>
  );
}
