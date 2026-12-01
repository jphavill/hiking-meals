import { defineConfig } from '@playwright/test';
const baseURL = new URL(process.env['E2E_BASE_URL'] || 'http://127.0.0.1:8004');
baseURL.pathname = baseURL.pathname.replace(/\/?$/, '/');

export default defineConfig({testDir:'e2e',fullyParallel:false,use:{baseURL:baseURL.href,trace:'retain-on-failure'},reporter:'list'});
