export class ApiError extends Error {
  constructor(status, code, message, headers = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

export const invalidRequest = () => new ApiError(400, "invalid_request", "Invalid request.");
export const unavailable = () => new ApiError(503, "unavailable", "Service temporarily unavailable.");
