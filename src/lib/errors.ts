import { NextResponse } from "next/server";
import { ZodError } from "zod";

export type ErrorCode =
  | "INVALID_INPUT"
  | "UNSUPPORTED_FILE"
  | "FILE_TOO_LARGE"
  | "UNREADABLE_DOCUMENT"
  | "UNAUTHORIZED_SESSION"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "DAILY_LIMIT"
  | "SARVAM_CREDITS_EXHAUSTED"
  | "SARVAM_UPSTREAM_ERROR"
  | "NOT_IN_DEMO"
  | "INTERNAL_ERROR";

export class AppError extends Error {
  public readonly status: number;
  public readonly code: ErrorCode;
  public readonly retryable: boolean;

  constructor(code: ErrorCode, message: string, status: number, retryable = false) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

export interface Problem {
  code: ErrorCode;
  message: string;
  retryable: boolean;
}

/** What people may know about something that went wrong. */
export function problemOf(err: unknown): { status: number; error: Problem } {
  if (err instanceof AppError) {
    return { status: err.status, error: { code: err.code, message: err.message, retryable: err.retryable } };
  }
  if (err instanceof ZodError) {
    return { status: 400, error: { code: "INVALID_INPUT", message: err.issues[0]?.message ?? "Invalid request payload.", retryable: false } };
  }
  return { status: 500, error: { code: "INTERNAL_ERROR", message: "Something went wrong on the server. Please retry.", retryable: true } };
}

export function errorResponse(err: unknown) {
  const { status, error } = problemOf(err);
  return NextResponse.json({ error }, { status });
}
