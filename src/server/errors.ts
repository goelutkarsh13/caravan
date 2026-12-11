export type DomainErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "POLL_CLOSED"
  | "INVALID";

/** An expected failure that is safe to show to the user. */
export class DomainError extends Error {
  constructor(
    public code: DomainErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}
