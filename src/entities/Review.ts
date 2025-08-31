export interface Review {
  id: number;
  serviceProviderId: number;
  consumerId: number;
  rating: number; // 1-5
  comment?: string;
  createdAt: Date;
}
