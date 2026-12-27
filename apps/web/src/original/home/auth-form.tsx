"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client-api";
import { HomeFrame } from "./site";
export default function AuthForm({ register = false }: { register?: boolean }) {
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const router = useRouter();
  return (
    <HomeFrame>
      <section className="mf-auth">
        <div className="mf-scenery">
          <img className="mf-art" src="/original/alpine.webp" alt="" />
          <p>Statement check · Sample</p>
          <h2>The same total can hide two different purchases.</h2>
          <dl>
            <div>
              <dt>Statement</dt>
              <dd>$5.00 + $20.00</dd>
            </div>
            <div>
              <dt>Account</dt>
              <dd>$12.50 + $12.50</dd>
            </div>
            <div>
              <dt>Total per file</dt>
              <dd>$25.00</dd>
            </div>
          </dl>
        </div>
        <div className="mf-panel">
          <h1>{register ? "Create a test account" : "Sign in to MyFinance"}</h1>
          <p>
            Use fictional data. Bank connections and purchases are simulated.
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setError("");
              if (busy) return;
              setBusy(true);
              try {
                await api("auth/" + (register ? "register" : "login"), "POST", {
                  email,
                  password,
                });
                setPassword("");
                router.replace("/dashboard");
              } catch (e) {
                setError((e as Error).message);
                requestAnimationFrame(() =>
                  document.getElementById("auth-error")?.focus(),
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            <div className="flex flex-wrap -mx-3 mb-4">
              <div className="w-full px-3">
                <label
                  className="block text-gray-300 text-sm font-medium mb-1"
                  htmlFor="email"
                >
                  Email{" "}
                  {register && (
                    <span className="text-red-600" aria-hidden>
                      *
                    </span>
                  )}
                </label>
                <input
                  id="email"
                  name="email"
                  inputMode="email"
                  spellCheck={false}
                  aria-label="Email"
                  type="email"
                  autoComplete="email"
                  className="form-input w-full text-gray-300"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  maxLength={254}
                />
              </div>
            </div>
            <div className="flex flex-wrap -mx-3 mb-4">
              <div className="w-full px-3">
                <label
                  className="block text-gray-300 text-sm font-medium mb-1"
                  htmlFor="password"
                >
                  Password{" "}
                  {register && (
                    <span className="text-red-600" aria-hidden>
                      *
                    </span>
                  )}
                </label>
                <input
                  id="password"
                  name="password"
                  aria-describedby="password-note"
                  aria-label="Password"
                  type="password"
                  autoComplete={register ? "new-password" : "current-password"}
                  className="form-input w-full text-gray-300"

                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={12}
                  maxLength={128}
                  required
                />
                <small id="password-note">Use 12–128 characters.</small>
              </div>
            </div>
            {!register && (
              <div className="flex flex-wrap -mx-3 mb-4">
                <div className="w-full px-3">
                  <div className="flex flex-wrap gap-2 justify-between">
                    <span className="text-gray-400 text-sm">
                      Session lasts up to 7 days
                    </span>
                    <Link
                      href="/reset-password"
                      className="text-purple-600 hover:text-gray-200 transition duration-150 ease-in-out"
                    >
                      Password help
                    </Link>
                  </div>
                </div>
              </div>
            )}
            {error && (
              <p
                id="auth-error"
                tabIndex={-1}
                role="alert"
                className="text-red-500 text-sm mb-4"
              >
                {error}
              </p>
            )}
            <div className="flex flex-wrap -mx-3 mt-6">
              <div className="w-full px-3">
                <button
                  disabled={busy}
                  className="btn text-white bg-purple-600 hover:bg-purple-700 w-full"
                >
                  {busy ? "Please wait…" : register ? "Sign up" : "Sign in"}
                </button>
              </div>
            </div>
          </form>
          <div className="text-gray-400 text-center mt-6">
            {register ? "Already have an account?" : "New to MyFinance?"}{" "}
            <Link
              href={register ? "/signin" : "/signup"}
              className="text-purple-600 hover:text-gray-200 transition duration-150 ease-in-out"
            >
              {register ? "Sign in" : "Sign up"}
            </Link>
          </div>
        </div>
      </section>
    </HomeFrame>
  );
}
