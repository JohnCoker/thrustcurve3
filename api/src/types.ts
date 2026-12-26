// API Response and Request Types
//
// These name the types in schema.ts, which is generated from the OpenAPI spec (config/api_v1.yml) by
// `npm run generate`. Change the spec, not that file.
//
// A request that worked with an earlier version must still be accepted, and no property may be removed. The type of a
// response is what the API really returns, so one that was wrong is corrected. spec/types/compat.ts checks this. The few
// properties declared here are stricter than the spec, to catch a mistaken request, or describe what the client changes.

import type { components } from './schema.js';

/** The generated types of every operation and schema, such as for use with openapi-fetch. */
export type { paths, operations, components } from './schema.js';

type Schema<Name extends keyof components['schemas']> = components['schemas'][Name];

export interface NameAndAbbrev extends Schema<'NameAndAbbrev'> {}
export interface MetadataRequest extends Schema<'MetadataRequest'> {}
export interface MetadataResponse extends Schema<'MetadataResponse'> {}

export interface Criterion extends Schema<'Criterion'> {}

export interface SearchRequest extends Schema<'SearchRequest'> {}
export interface SearchResult extends Schema<'SearchResult'> {}
export interface SearchResponse extends Schema<'SearchResponse'> {}

export interface DownloadOptions extends Omit<Schema<'DownloadRequest'>, 'motorId' | 'motorIds'> {}
/** One motor or several, but not both. */
export type DownloadRequest = DownloadOptions & (
  { motorIds: string[]; motorId?: never } |
  { motorId: string; motorIds?: never }
);

export interface DataSample extends Schema<'DataSample'> {}
export interface DownloadResult extends Schema<'DownloadResult'> {
  /** text of the simulator file, already decoded from Base64. Omitted unless the request data is file or both. */
  data?: string;
}
export interface DownloadResponse extends Schema<'DownloadResponse'> {
  /** simulator files, newest first. Use the first result. */
  results: DownloadResult[];
}

export interface Adapter extends Schema<'Adapter'> {}
export interface Rocket extends Schema<'Rocket'> {}
export interface GetRocketsRequest extends Schema<'GetRocketsRequest'> {
  /** account email address */
  username: string;
}
export interface GetRocketsResponse extends Schema<'GetRocketsResponse'> {}
export interface SaveRocketsRequest extends Schema<'SaveRocketsRequest'> {
  /** account email address */
  username: string;
  /** account password */
  password: string;
  rockets: Rocket[];
}
export interface SavedRocket extends Schema<'SavedRocket'> {}
export interface SaveRocketsResponse extends Schema<'SaveRocketsResponse'> {}

export interface GuideRocket extends Schema<'GuideRocket'> {}
export interface MotorGuideRequest extends Schema<'MotorGuideRequest'> {}
/** A motor judged for the rocket. If simulationsRun is zero, the values that come from a simulation are missing. */
export interface MotorGuideResult extends Schema<'MotorGuideResult'> {}
export interface MotorGuideResponse extends Schema<'MotorGuideResponse'> {}
