export interface UserProfile {
	id: string
	email: string
	name: string | null
	avatarUrl: string | null
	timezone: string
}

export interface ChapterMember {
	id: string
	userId: string
	chapterId: string
	role: 'ADMIN' | 'MEMBER'
	users?: UserProfile[]
	encryptedChapterKey?: string | null
	keyNonce?: string | null
	encryptedBlob?: string | null
	nonce?: string | null
	// Decrypted fields — populated client-side after decryption
	name?: string
	joinedAt?: string
}

export interface Chapter {
  id: string
  creatorId: string
  isPublic: boolean
  encryptedBlob: string | null
  nonce: string | null
  encryptedChapterKey: string | null
  keyNonce: string | null
  chapterMembers?: ChapterMember[]
  // Decrypted fields — populated client-side after decryption
  name: string
  description: string | null
  createdAt: string
}

export enum MeetingStatus {
	SCHEDULED = 'SCHEDULED',
	ACTIVE = 'ACTIVE',
	COMPLETED = 'COMPLETED',
	CANCELLED = 'CANCELLED'
}

export enum MeetingFrequency {
	MINUTES = 'MINUTES',
	DAILY = 'DAILY',
	WEEKLY = 'WEEKLY',
	MONTHLY = 'MONTHLY',
	MONTHLY_WEEKDAY = 'MONTHLY_WEEKDAY'
}

export const meetingFrequencyReadable = {
	MINUTES: 'Minutes',
	DAILY: 'Days',
	WEEKLY: 'Weeks',
	MONTHLY: 'Months (same date)',
	MONTHLY_WEEKDAY: 'Months (same weekday, e.g. 1st Thursday)'
}

export enum SpinnerSize { 
	LG = 'LG',
	SM = 'SM' 
}

export interface Meeting {
	id: string
	chapterId: string
	scheduledAt: string
	duration: number
	status: MeetingStatus
	recurringGroupId: string | null
	locationEncryptedBlob?: string | null
	locationNonce?: string | null
	chapter?: Chapter
	topics?: Topic[]
	// Decrypted fields — populated client-side after decryption
	videoCallLink?: string | null
	physicalAddress?: string | null
}

export const meetingStatusReadable = {
	SCHEDULED: 'Scheduled',
	ACTIVE: 'Active Now',
	COMPLETED: 'Completed',
	CANCELLED: 'Cancelled'
}

export interface RecurringRule {
	id: string
	chapterId: string
	frequency: MeetingFrequency
	interval: number
	startDate: string
	endDate: string | null
	duration: number
}

export type TopicStatus = 'PENDING' | 'SELECTED' | 'DISCUSSED'

export interface Theme {
	id: string
	chapterId: string
	encryptedBlob?: string | null
	nonce?: string | null
	// Decrypted fields — populated client-side after decryption
	name: string
	createdAt: string
}

// PERSONAL: a user's own idea, in no chapter or meeting, encrypted with their userKey.
// WHEEL: submitted to a meeting and shown on its spin wheel.
// DISCUSSION: added during a meeting; never on the wheel.
export type TopicType = 'PERSONAL' | 'WHEEL' | 'DISCUSSION'

export interface Topic {
	id: string
	type: TopicType
	chapterId: string | null
	// The user who created the topic. Null only for topics that predate owners being recorded.
	ownerId: string | null
	url?: string
	status: TopicStatus
	encryptedBlob?: string
	nonce?: string
	// Chapter theme ids for WHEEL topics. For PERSONAL topics these are ids into the
	// user's personal theme list instead (a personal topic has no chapter).
	themeIds?: string[] | null
	// Decrypted fields — populated client-side after decryption
	title: string
	description: string | null
	createdAt: string
}

// An entry in the user's personal theme list, encrypted with their userKey.
export interface PersonalTheme {
	id: string
	name: string
}