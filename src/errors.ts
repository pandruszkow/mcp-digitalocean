/** An error whose message is safe and useful to show to the model. Anything else is reported as an internal error. */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolError";
  }
}
