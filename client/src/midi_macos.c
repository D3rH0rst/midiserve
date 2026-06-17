#include "midi.h"

// stub — implement with CoreMIDI (MIDIClientCreate / MIDIInputPortCreate) when needed

int      midi_num_devs(void)                         { return 0; }
void     midi_print_info(int index)                  { (void)index; }
MidiDev *midi_open(int index)                        { (void)index; return NULL; }
void     midi_close(MidiDev *dev)                    { (void)dev; }
int      midi_poll(MidiDev *dev, MidiPacket *out)    { (void)dev; (void)out; return 0; }
void     midi_wait(MidiDev *dev, int timeout_ms)     { (void)dev; usleep((unsigned)(timeout_ms * 1000)); }
