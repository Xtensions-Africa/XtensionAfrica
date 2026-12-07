export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const notFound = (m = "Not found") => new HttpError(404, m);
export const forbidden = (m = "Forbidden") => new HttpError(403, m);
export const unauthorized = (m = "Sign in required") => new HttpError(401, m);
export const conflict = (m = "Conflict") => new HttpError(409, m);
export const badRequest = (m = "Bad request") => new HttpError(400, m);
