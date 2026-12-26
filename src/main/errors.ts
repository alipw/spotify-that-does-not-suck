/** A failure whose message is written for the person using the app. */
export class AppError extends Error {
  readonly status: number
  constructor(message: string, status = 0) {
    super(message)
    this.status = status
  }
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
