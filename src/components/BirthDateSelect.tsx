import { useId, useMemo } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import {
  DEFAULT_MIN_BIRTH_AGE,
  EMPTY_BIRTH_DATE_PARTS,
  MIN_BIRTH_YEAR,
  MONTH_I18N_KEYS,
  daysInMonth,
  getBirthYears,
  hasAnyBirthDatePart,
  type BirthDateParts,
} from '@/lib/birthDate';

export interface BirthDateSelectProps {
  idPrefix?: string;
  testIdPrefix?: string;
  parts: BirthDateParts;
  onChange: (next: BirthDateParts) => void;
  disabled?: boolean;
  required?: boolean;
  minAge?: number;
  minYear?: number;
  referenceYear?: number;
  label?: string;
  hint?: string;
  secondaryHint?: string;
  error?: string | null;
}

export function BirthDateSelect({
  idPrefix,
  testIdPrefix = 'birthdate',
  parts,
  onChange,
  disabled = false,
  required = false,
  minAge = DEFAULT_MIN_BIRTH_AGE,
  minYear = MIN_BIRTH_YEAR,
  referenceYear,
  label,
  hint,
  secondaryHint,
  error,
}: BirthDateSelectProps) {
  const intl = useIntl();
  const autoId = useId();
  const baseId = idPrefix ?? `birthdate-${autoId}`;

  const dayId = `${baseId}-day`;
  const monthId = `${baseId}-month`;
  const yearId = `${baseId}-year`;
  const hintId = `${baseId}-hint`;
  const secondaryHintId = `${baseId}-secondary-hint`;
  const errorId = `${baseId}-error`;

  const parsedMonth = parts.month ? Number(parts.month) : null;
  const parsedYear = parts.year ? Number(parts.year) : null;
  const maxDay = daysInMonth(parsedMonth, parsedYear);

  const days = useMemo(() => {
    const out: number[] = [];
    for (let d = 1; d <= maxDay; d += 1) {
      out.push(d);
    }
    return out;
  }, [maxDay]);

  const years = useMemo(() => {
    const base = getBirthYears({ minAge, minYear, referenceYear });
    if (parsedYear && Number.isInteger(parsedYear) && !base.includes(parsedYear)) {
      return [...base, parsedYear].sort((a, b) => b - a);
    }
    return base;
  }, [minAge, minYear, referenceYear, parsedYear]);

  const describedBy = [
    hint ? hintId : null,
    secondaryHint ? secondaryHintId : null,
    error ? errorId : null,
  ]
    .filter(Boolean)
    .join(' ') || undefined;

  const canClear = !disabled && hasAnyBirthDatePart(parts);
  const invalid = Boolean(error);

  const handleDayChange = (nextDay: string) => {
    onChange({ ...parts, day: nextDay });
  };

  const handleMonthChange = (nextMonth: string) => {
    const nextMonthNum = nextMonth ? Number(nextMonth) : null;
    const nextMax = daysInMonth(nextMonthNum, parsedYear);
    const nextDay = parts.day && Number(parts.day) > nextMax ? '' : parts.day;
    onChange({
      ...parts,
      day: nextDay,
      month: nextMonth,
    });
  };

  const handleYearChange = (nextYear: string) => {
    const nextYearNum = nextYear ? Number(nextYear) : null;
    const nextMax = daysInMonth(parsedMonth, nextYearNum);
    const nextDay = parts.day && Number(parts.day) > nextMax ? '' : parts.day;
    onChange({
      ...parts,
      day: nextDay,
      year: nextYear,
    });
  };

  const handleClear = () => {
    onChange({ ...EMPTY_BIRTH_DATE_PARTS });
  };

  const dayLabel = intl.formatMessage({ id: 'auth.birthDateDay' });
  const monthLabel = intl.formatMessage({ id: 'auth.birthDateMonth' });
  const yearLabel = intl.formatMessage({ id: 'auth.birthDateYear' });
  const legendText = label ?? intl.formatMessage({ id: 'auth.birthDate' });

  return (
    <fieldset
      className="primo-birthdate-fieldset"
      data-testid={`${testIdPrefix}-group`}
      aria-describedby={describedBy}
    >
      <legend className="primo-birthdate-legend">{legendText}</legend>

      <div className="primo-birthdate-grid">
        <div className="primo-birthdate-col">
          <label htmlFor={dayId} className="primo-birthdate-sublabel">
            {dayLabel}
          </label>
          <select
            id={dayId}
            name="birth_day"
            autoComplete="bday-day"
            className="primo-select primo-birthdate-select"
            data-testid={`${testIdPrefix}-day`}
            value={parts.day}
            disabled={disabled}
            required={required}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            onChange={(ev) => handleDayChange(ev.target.value)}
          >
            <option value="">{dayLabel}</option>
            {days.map((d) => (
              <option key={d} value={String(d)}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div className="primo-birthdate-col">
          <label htmlFor={monthId} className="primo-birthdate-sublabel">
            {monthLabel}
          </label>
          <select
            id={monthId}
            name="birth_month"
            autoComplete="bday-month"
            className="primo-select primo-birthdate-select"
            data-testid={`${testIdPrefix}-month`}
            value={parts.month}
            disabled={disabled}
            required={required}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            onChange={(ev) => handleMonthChange(ev.target.value)}
          >
            <option value="">{monthLabel}</option>
            {MONTH_I18N_KEYS.map((key, index) => (
              <option key={key} value={String(index + 1)}>
                {intl.formatMessage({ id: key })}
              </option>
            ))}
          </select>
        </div>

        <div className="primo-birthdate-col">
          <label htmlFor={yearId} className="primo-birthdate-sublabel">
            {yearLabel}
          </label>
          <select
            id={yearId}
            name="birth_year"
            autoComplete="bday-year"
            className="primo-select primo-birthdate-select"
            data-testid={`${testIdPrefix}-year`}
            value={parts.year}
            disabled={disabled}
            required={required}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            onChange={(ev) => handleYearChange(ev.target.value)}
          >
            <option value="">{yearLabel}</option>
            {years.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>

      {canClear && (
        <div className="primo-birthdate-actions">
          <button
            type="button"
            className="primo-btn primo-btn-secondary primo-birthdate-clear-btn"
            data-testid={`${testIdPrefix}-clear`}
            aria-label={intl.formatMessage({ id: 'auth.birthDateClearAria' })}
            onClick={handleClear}
          >
            <FormattedMessage id="auth.birthDateClear" />
          </button>
        </div>
      )}

      {error && (
        <p
          id={errorId}
          className="primo-field-error"
          role="alert"
          data-testid={`${testIdPrefix}-error`}
        >
          {error}
        </p>
      )}

      {hint && (
        <span id={hintId} className="primo-birthdate-hint" data-testid={`${testIdPrefix}-hint`}>
          {hint}
        </span>
      )}

      {secondaryHint && (
        <span id={secondaryHintId} className="primo-birthdate-hint">
          {secondaryHint}
        </span>
      )}
    </fieldset>
  );
}
