#pragma once
#include "midiserve.h"

typedef struct MidiDev MidiDev;

int      midi_num_devs(void);
void     midi_print_info(int index);
MidiDev *midi_open(int index);
void     midi_close(MidiDev *dev);
int      midi_poll(MidiDev *dev, MidiPacket *out);   // 1 = packet written, 0 = empty
void     midi_wait(MidiDev *dev, int timeout_ms);    // block until data arrives or timeout
