import { z } from 'zod';

/**
 * Response schemas. Loose objects: unknown extra fields are kept and ignored,
 * so the backend can add fields without breaking older CLI versions.
 */

export const ExecuteResponseSchema = z.looseObject({
  executionId: z.string().min(1),
  message: z.string().nullish(),
  status: z.string().nullish(),
});
export type ExecuteResponse = z.infer<typeof ExecuteResponseSchema>;

const count = z.number().nullish();

export const ExecutionStatusSchema = z.looseObject({
  name: z.string().nullish(),
  executionId: z.string().min(1),
  dateTime: z.string().nullish(),
  environmentName: z.string().nullish(),
  status: z.string().min(1),
  totalExecuted: count,
  passedCount: count,
  failedCount: count,
  passedPercentage: count,
  failedPercentage: count,
});
export type ExecutionStatus = z.infer<typeof ExecutionStatusSchema>;

export const WhoAmISchema = z.looseObject({
  workspace: z.looseObject({
    id: z.string().min(1),
    name: z.string().nullish(),
  }),
  apiKey: z.looseObject({
    id: z.string().min(1),
    name: z.string().nullish(),
    last4: z.string().nullish(),
    scopes: z.array(z.string()).nullish(),
    createdAt: z.string().nullish(),
    expiresAt: z.string().nullish(),
  }),
  createdBy: z
    .looseObject({
      id: z.string().nullish(),
      name: z.string().nullish(),
    })
    .nullish(),
  plan: z.string().nullish(),
});
export type WhoAmI = z.infer<typeof WhoAmISchema>;

/** Scopes the CLI needs for `run` and `status`. */
export const REQUIRED_SCOPES = ['testsuite:execute', 'requestchain:execute', 'execution:read'] as const;
