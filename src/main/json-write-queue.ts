import { atomicJsonWrite } from "./fs-utils";

export class JsonWriteQueue {
  private chain: Promise<void> = Promise.resolve();
  private accumulatedError: unknown = null;

  constructor(
    private readonly filePath: string,
    private readonly onError: (error: unknown) => void,
  ) {}

  enqueue(value: unknown): Promise<void> {
    const snapshot = structuredClone(value);
    const operation = this.chain.then(() =>
      atomicJsonWrite(this.filePath, snapshot)
    );
    this.chain = operation.catch((error) => {
      if (this.accumulatedError === null) {
        this.accumulatedError = error;
      }
      try {
        this.onError(error);
      } catch (reportError) {
        console.error("JSON 写入错误回调失败", reportError);
      }
    });
    return operation;
  }

  async flush(): Promise<void> {
    await this.chain;
    if (this.accumulatedError !== null) {
      const error = this.accumulatedError;
      this.accumulatedError = null;
      throw error;
    }
  }
}
