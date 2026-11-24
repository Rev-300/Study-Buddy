// Caps on how many pieces one file may become. Real notes are far below these; a file made of
// millions of tiny sections would otherwise exhaust memory or produce an unsavable note.
import { HttpError } from "../errors.js";

export const MAX_BLOCKS = 100_000;
export const MAX_CHUNKS = 100_000;

export const tooManyPieces = () =>
  new HttpError(400, "This file is split into too many tiny sections to use. Try a simpler version of it.");
