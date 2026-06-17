#include <stdio.h>
#include <stdlib.h>
#include "midi.h"
#include <mmeapi.h>

#define QUEUE_CAP 256

struct MidiDev {
	HMIDIIN          handle;
	HANDLE           event;
	MidiPacket       queue[QUEUE_CAP];
	int              head;
	int              tail;
	CRITICAL_SECTION lock;
};

static void CALLBACK midi_callback(HMIDIIN hMidi, UINT msg, DWORD_PTR instance, DWORD_PTR param1, DWORD_PTR param2) {
	if (msg != MIM_DATA) return;

	MidiDev *dev = (MidiDev *)instance;

	MidiPacket packet = { 0 };
	packet.timestamp  = (uint64_t)param2;
	packet.status     = (uint8_t)(param1         & 0xFF);
	packet.data1      = (uint8_t)((param1 >>  8) & 0xFF);
	packet.data2      = (uint8_t)((param1 >> 16) & 0xFF);

	EnterCriticalSection(&dev->lock);
	int next = (dev->head + 1) % QUEUE_CAP;
	if (next != dev->tail) {
		dev->queue[dev->head] = packet;
		dev->head = next;
	}
	LeaveCriticalSection(&dev->lock);
	SetEvent(dev->event);
}

int midi_num_devs(void) {
	return (int)midiInGetNumDevs();
}

void midi_print_info(int index) {
	MIDIINCAPSW caps;
	if (midiInGetDevCapsW((UINT)index, &caps, sizeof(caps)) != MMSYSERR_NOERROR) return;
	printf("  Manufacturer ID:     %d\n",  caps.wMid);
	printf("  Product ID:          %d\n",  caps.wPid);
	printf("  Driver Version:      %d\n",  caps.vDriverVersion);
	printf("  Name:                %S\n",  caps.szPname);
	printf("  Driver Capabilities: %d\n",  caps.dwSupport);
}

MidiDev *midi_open(int index) {
	MidiDev *dev = (MidiDev *)calloc(1, sizeof(MidiDev));
	if (!dev) return NULL;

	InitializeCriticalSection(&dev->lock);

	dev->event = CreateEvent(NULL, FALSE, FALSE, NULL);
	if (!dev->event) {
		printf("CreateEvent failed with error: %lu\n", GetLastError());
		DeleteCriticalSection(&dev->lock);
		free(dev);
		return NULL;
	}

	MMRESULT res = midiInOpen(&dev->handle, (UINT)index, (DWORD_PTR)midi_callback, (DWORD_PTR)dev, CALLBACK_FUNCTION);
	if (res != MMSYSERR_NOERROR) {
		printf("midiInOpen failed with %u\n", res);
		CloseHandle(dev->event);
		DeleteCriticalSection(&dev->lock);
		free(dev);
		return NULL;
	}

	midiInStart(dev->handle);
	return dev;
}

void midi_close(MidiDev *dev) {
	if (!dev) return;
	midiInStop(dev->handle);
	midiInClose(dev->handle);
	CloseHandle(dev->event);
	DeleteCriticalSection(&dev->lock);
	free(dev);
}

void midi_wait(MidiDev *dev, int timeout_ms) {
	WaitForSingleObject(dev->event, (DWORD)timeout_ms);
}

int midi_poll(MidiDev *dev, MidiPacket *out) {
	EnterCriticalSection(&dev->lock);
	if (dev->tail == dev->head) {
		LeaveCriticalSection(&dev->lock);
		return 0;
	}
	*out      = dev->queue[dev->tail];
	dev->tail = (dev->tail + 1) % QUEUE_CAP;
	LeaveCriticalSection(&dev->lock);
	return 1;
}
