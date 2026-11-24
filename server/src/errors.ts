/** An error with an HTTP status. The error handler in index.ts sends { error: message }. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
