"use client";

import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";
import { adminLoginRequest } from "@/lib/api";

export default function AdminLoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm
        heading="Administrator sign in"
        description="For platform administrators only. Store managers and marketmasters sign in at their own supermarket's login page."
        submit={adminLoginRequest}
      />
    </Suspense>
  );
}
