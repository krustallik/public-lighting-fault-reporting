export interface LocalTestSubmitResponse {
  success: true;
  status: 'local_test_received' | 'locally_recorded';
  duplicate: boolean;
  /** The report was sent on to the city system. */
  forwarded?: boolean;
  /** The report went to the city, which did not answer clearly. The same attempt may be repeated after `retryAfterSeconds`. */
  unconfirmed?: true;
  retryAfterSeconds?: number;
  filesReceived: number;
  receiptId: string;
}

export interface LocalTestSubmitErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
  };
}
