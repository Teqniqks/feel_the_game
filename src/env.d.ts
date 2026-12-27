/// <reference types="astro/client" />

declare namespace App {
  interface AdminSession {
    sid: string;
    usr: string;
    iat: number;
    exp: number;
    csrf: string;
  }

  interface Locals {
    cspNonce: string;
    adminSession: AdminSession | null;
  }
}
