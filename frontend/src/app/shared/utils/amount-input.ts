import { Directive, ElementRef, forwardRef, inject } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { formatAmount } from './amount';

@Directive({
  selector: 'input[type=number][step=any]',
  standalone: true,
  providers: [{provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => AmountInput), multi: true}],
  host: {'(focus)': 'focus()', '(input)': 'input()', '(blur)': 'blur()'}
})
export class AmountInput implements ControlValueAccessor {
  private element = inject(ElementRef<HTMLInputElement>).nativeElement;
  private value: string | number | null = null;
  private focused = false;
  private change: (value: number | null) => void = () => {};
  private touched = () => {};

  writeValue(value: string | number | null) {
    this.value = value;
    this.render();
  }
  registerOnChange(fn: (value: number | null) => void) { this.change = fn; }
  registerOnTouched(fn: () => void) { this.touched = fn; }
  setDisabledState(disabled: boolean) { this.element.disabled = disabled; }
  focus() { this.focused = true; this.render(); this.element.select(); }
  input() {
    this.value = this.element.value || null;
    this.change(this.value === null ? null : Number(this.value));
  }
  blur() { this.focused = false; this.render(); this.touched(); }
  private render() {
    this.element.value = this.focused ? String(this.value ?? '') : formatAmount(this.value, '').replaceAll(',', '');
  }
}
