/** One board as the home page lists it. */
export type HomeBoard = {
  id: string;
  name: string;
  updatedAt: string;
  count: number;
  colors: string[];
  starred: boolean;
  space: string;
  status?: string;
  role?: "owner" | "editor" | "commenter" | "viewer";
  owner?: string;
};
