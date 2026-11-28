import { atomicJsonWrite } from "./fs-utils";

export class JsonWriteQueue {
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private readonly filePath: string,
    private readonly onError: (error: unknown) => void,
  ) {}

  enqueue(value: unknown): Promise<void> {
    this.chain = this.chain
      .then(() => atomicJsonWrite(this.filePath, value))
      .catch(this.onError);
    return this.chain;
  }

  flush(): Promise<void> {
    return this.chain;
  }
}
