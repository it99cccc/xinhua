import type { Channel, ChannelRouting } from '@/types/scheme';
import { channelDisplayName } from './labels';

type Routed = { channel: Channel; channelRouting?: ChannelRouting };

export function channelRouting(channel: Channel, businessLine?: string, confirmation?: string): ChannelRouting | undefined {
  const line = businessLine?.trim();
  if (!line && channel !== '财富') return;
  return { businessLine: line || channel, ...(confirmation?.trim() && { confirmation: confirmation.trim() }) };
}

export function planChannelLabel(item: Routed) {
  const parent = channelDisplayName(item.channel);
  const line = item.channelRouting?.businessLine;
  return line && line !== parent && line !== item.channel ? parent + ' / ' + line : parent;
}
