/** What the server answers to an accepted report. */
export interface ReportReceipt {
  success: true;
  duplicate: boolean;
  /** The report was sent on to the city system. */
  forwarded?: boolean;
  /** The report went to the city, which did not answer clearly. The same attempt may be repeated after `retryAfterSeconds`. */
  unconfirmed?: true;
  retryAfterSeconds?: number;
  filesReceived: number;
  receiptId: string;
}
