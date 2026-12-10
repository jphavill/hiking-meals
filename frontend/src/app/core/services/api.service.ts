import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { Food, Page } from '../models/models';

@Injectable({providedIn: 'root'})
export class ApiService {
  private http = inject(HttpClient);
  url(path: string): string { return 'api' + path; }
  get<T>(path: string): Promise<T> { return firstValueFrom(this.http.get<T>(this.url(path))); }
  post<T>(path: string, body: unknown): Promise<T> { return firstValueFrom(this.http.post<T>(this.url(path), body)); }
  put<T>(path: string, body: unknown): Promise<T> { return firstValueFrom(this.http.put<T>(this.url(path), body)); }
  patch<T>(path: string, body: unknown): Promise<T> { return firstValueFrom(this.http.patch<T>(this.url(path), body)); }
  delete<T>(path: string): Promise<T> { return firstValueFrom(this.http.delete<T>(this.url(path))); }

  async listFoods(): Promise<Food[]> {
    const foods = new Map<number, Food>();
    let offset = 0;
    let page: Page<Food>;
    do {
      page = await this.get<Page<Food>>('/foods?limit=500&offset=' + offset);
      for (const food of page.items) foods.set(food.id, food);
      offset += page.items.length;
    } while (page.items.length && offset < page.total);
    return [...foods.values()];
  }
}
export function errorMessage(error: unknown): string {
  const e = error as {error?: {error?: {message?: string; fields?: {path: string; message: string}[]}}; message?: string};
  const detail = e.error?.error;
  return detail ? [detail.message, ...(detail.fields ?? []).map(f => `${f.path}: ${f.message}`)].join('\n')
    : e.message || 'Request failed. Your changes have been preserved. Please retry.';
}
