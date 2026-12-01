export type EnrichInput = {
  raw: string;
  activeListId?: string | null;
  activeListTitle?: string | null;
};

export type EnrichedMeaning = {
  title: string;
  items?: string[];
  locationText?: string | null;
  possibleJobId?: string | null;
  listAction?: 'create' | 'append' | 'none';
  confidence: number;
};
