import { Pipe, PipeTransform } from '@angular/core';

const decimal = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function formatAmount(value: unknown, fallback = 'Unknown'): string {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return fallback;
  const rounded = decimal.format(Number(value));
  return rounded === '0.0' || rounded === '-0.0' ? '0' : rounded;
}

@Pipe({ name: 'amount', standalone: true })
export class AmountPipe implements PipeTransform {
  transform = formatAmount;
}
