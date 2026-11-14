/** Completed units within the named conversion operation. No time estimate is implied. */
export interface ConversionWorkProgress {
  stage: 'prepare' | 'analyze' | 'preprocess' | 'vectorize' | 'optimize';
  completed: number;
  total: number;
  detail: string;
  /** Finished algorithm steps, including partial completion of a bounded step. */
  overallCompleted?: number;
  overallTotal?: number;
  /** Completed substeps inside centerline vectorization. */
  workCompleted?: number;
}
