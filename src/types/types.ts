export interface captureClient {
  id: string;
  name: string;
  email: string;
  planId: string;
  planName: string;
  message: string;
  phone: string;
  status: string;
  chatMessage: string;
  lastInteraction: Date;
}

export interface ChatMessage {
  role: string;
  text: string;
}

export interface SaveChatBody {
  name: string;
  email: string;
  projectType: string;
  messages: ChatMessage[];
}
