"use client";

import { useActionState, useState } from "react";
import { signIn, signUp } from "./actions";
import { FormMessage } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function LoginForm({ next, initialError }: { next?: string; initialError?: string }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [signInState, signInAction] = useActionState(signIn, initialError ? { error: initialError } : undefined);
  const [signUpState, signUpAction] = useActionState(signUp, undefined);
  const isSignIn = mode === "signin";

  return (
    <div className="card p-6">
      <h1 className="text-xl font-semibold text-slate-900">{isSignIn ? "Sign in" : "Create an account"}</h1>
      <p className="mt-1 text-sm text-slate-600">
        {isSignIn
          ? "Use the account your administrator set up for you."
          : "The first account becomes the Owner. Later accounts start as Viewers until the Owner assigns a role."}
      </p>

      <form action={isSignIn ? signInAction : signUpAction} className="mt-6 space-y-4">
        <input type="hidden" name="next" value={next ?? "/"} />
        {!isSignIn && (
          <div>
            <label htmlFor="full_name" className="label">Full name</label>
            <input id="full_name" name="full_name" className="input" autoComplete="name" required />
          </div>
        )}
        <div>
          <label htmlFor="email" className="label">Email</label>
          <input id="email" name="email" type="email" className="input" autoComplete="email" required />
        </div>
        <div>
          <label htmlFor="password" className="label">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            className="input"
            autoComplete={isSignIn ? "current-password" : "new-password"}
            minLength={isSignIn ? undefined : 8}
            required
          />
        </div>
        <FormMessage state={isSignIn ? signInState : signUpState} />
        <SubmitButton className="btn-primary w-full" pendingText={isSignIn ? "Signing in…" : "Creating account…"}>
          {isSignIn ? "Sign in" : "Create account"}
        </SubmitButton>
      </form>

      <p className="mt-4 text-center text-sm text-slate-600">
        {isSignIn ? "New here? " : "Already have an account? "}
        <button type="button" className="link" onClick={() => setMode(isSignIn ? "signup" : "signin")}>
          {isSignIn ? "Create an account" : "Sign in"}
        </button>
      </p>
    </div>
  );
}
