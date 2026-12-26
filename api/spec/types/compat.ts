// Compile-time checks that requests written for 1.4.0 are still accepted and that every property it had is still there
// with the same type, which `npm test` runs with tsc. A property may become optional, and a type that never matched what
// the API returns may be corrected, which is listed here as an exception.
// An error here means the change needs a new major version of the client, or an override in src/types.ts.

import type * as Old from './v1.4.js';
import type * as New from '../../src/api.js';

/** The type with every property required, at any depth. */
type Present<T> = T extends object ? { [K in keyof T]-?: Present<T[K]> } : T;

/** Every property of the old type is in the new one with a compatible type, although it may now be optional. */
type Reads<Before, After> = Present<After> extends Present<Before> ? true : false;

/** Code that makes an old type can still pass it where the new one is expected. */
type Writes<Before extends After, After> = Before extends After ? true : false;

/** An old response with the type of a criterion's value corrected: it was string, but is whatever the request had. */
type Corrected<T extends { criteria: object[] }> = Omit<T, 'criteria'> & {
  criteria: (Omit<T['criteria'][number], 'value'> & Pick<New.Criterion, 'value'>)[];
};

type Check<T extends true[]> = T;

export type Compatible = Check<[
  Reads<Old.NameAndAbbrev, New.NameAndAbbrev>,
  Reads<Old.MetadataRequest, New.MetadataRequest>,
  Reads<Old.MetadataResponse, New.MetadataResponse>,
  Reads<Old.SearchRequest, New.SearchRequest>,
  Reads<Old.SearchResult, New.SearchResult>,
  Reads<Corrected<Old.SearchResponse>, New.SearchResponse>,
  Reads<Old.DownloadOptions, New.DownloadOptions>,
  Reads<Old.DownloadRequest, New.DownloadRequest>,
  Reads<Old.DataSample, New.DataSample>,
  Reads<Old.DownloadResult, New.DownloadResult>,
  Reads<Old.DownloadResponse, New.DownloadResponse>,
  Reads<Old.Rocket, New.Rocket>,
  Reads<Old.GetRocketsRequest, New.GetRocketsRequest>,
  Reads<Old.GetRocketsResponse, New.GetRocketsResponse>,
  Reads<Old.SaveRocketsRequest, New.SaveRocketsRequest>,
  Reads<Old.SaveRocketsResponse, New.SaveRocketsResponse>,
  Reads<Old.MotorGuideRequest, New.MotorGuideRequest>,
  Reads<Old.MotorGuideResult, New.MotorGuideResult>,
  Reads<Corrected<Old.MotorGuideResponse>, New.MotorGuideResponse>,

  Writes<Old.MetadataRequest, New.MetadataRequest>,
  Writes<Old.SearchRequest, New.SearchRequest>,
  Writes<Old.DownloadRequest, New.DownloadRequest>,
  Writes<Old.GetRocketsRequest, New.GetRocketsRequest>,
  Writes<Old.SaveRocketsRequest, New.SaveRocketsRequest>,
  Writes<Old.MotorGuideRequest, New.MotorGuideRequest>,
  Writes<Old.Rocket, New.Rocket>,
]>;

/** An interface can extend any of them but DownloadRequest, which has DownloadOptions for this. */
export interface MyDownload extends New.DownloadOptions { label: string }
export interface MyResult extends New.SearchResult { label: string }
