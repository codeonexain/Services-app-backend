import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn } from 'typeorm';

export interface ServiceProvider {
  id: number;
  name: string;
  city: string;
  skillset: string;
  contactNo: string;
  email?: string;
  description?: string;
  experience?: string;
  isActive: boolean;
  status: number; // 1 = active, 0 = inactive
  createdAt: Date;
  updatedAt: Date;
}
