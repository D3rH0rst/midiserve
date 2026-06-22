/*
 * midiserve_synth.c — FluidSynth WASM entry point for the midiserve frontend.
 *
 * Initialises FluidSynth with the OpenAL audio driver, loads a soundfont from
 * argv[1] (path inside the Emscripten virtual filesystem), then returns so the
 * OpenAL render thread keeps running in the background.
 *
 * JavaScript interface (via Emscripten module object):
 *
 *   module.callMain(['/sf.sf2'])
 *       Start the synth with the soundfont pre-written to /sf.sf2 via FS.
 *
 *   module._synth_send_midi(status, data1, data2)
 *       Send a MIDI message.  Handles note-on/off, CC (pedal, expression, …),
 *       and pitch bend.  status encodes type + channel (e.g. 0x90 = note-on
 *       ch0, 0xB1 = CC ch1).
 *
 *   module._synth_load_sf2()  → int (1 = success, 0 = failure)
 *       Hot-swap the soundfont by re-reading /sf.sf2 from the VFS.
 */

#include <stdio.h>
#include "fluidsynth.h"
#include <emscripten.h>

static fluid_settings_t     *g_settings = NULL;
static fluid_synth_t        *g_synth    = NULL;
static fluid_audio_driver_t *g_adriver  = NULL;
static int                   g_sfont_id = FLUID_FAILED;

int main(int argc, char *argv[])
{
    g_settings = new_fluid_settings();
    if (!g_settings) { fprintf(stderr, "FluidSynth: failed to create settings\n"); return 1; }

    fluid_settings_setstr(g_settings, "audio.driver", "openal");

    g_synth = new_fluid_synth(g_settings);
    if (!g_synth) { fprintf(stderr, "FluidSynth: failed to create synth\n"); return 1; }

    g_adriver = new_fluid_audio_driver(g_settings, g_synth);
    if (!g_adriver) { fprintf(stderr, "FluidSynth: failed to create audio driver\n"); return 1; }

    if (argc >= 2)
    {
        g_sfont_id = fluid_synth_sfload(g_synth, argv[1], 1);
        if (g_sfont_id == FLUID_FAILED)
            fprintf(stderr, "FluidSynth: failed to load soundfont: %s\n", argv[1]);
    }

    printf("FluidSynth ready.\n");
    return 0; /* audio render thread keeps running in the background */
}

EMSCRIPTEN_KEEPALIVE
void synth_send_midi(int status, int data1, int data2)
{
    int type, ch;
    if (!g_synth) return;
    type = status & 0xF0;
    ch   = status & 0x0F;
    switch (type)
    {
    case 0x90: fluid_synth_noteon(g_synth, ch, data1, data2);          break;
    case 0x80: fluid_synth_noteoff(g_synth, ch, data1);                break;
    case 0xB0: fluid_synth_cc(g_synth, ch, data1, data2);              break;
    case 0xE0: fluid_synth_pitch_bend(g_synth, ch, (data2 << 7)|data1); break;
    }
}

/* Reload the soundfont from /sf.sf2 in the Emscripten virtual filesystem. */
EMSCRIPTEN_KEEPALIVE
int synth_load_sf2(void)
{
    if (!g_synth) return 0;
    if (g_sfont_id != FLUID_FAILED)
    {
        fluid_synth_sfunload(g_synth, g_sfont_id, 1);
        g_sfont_id = FLUID_FAILED;
    }
    g_sfont_id = fluid_synth_sfload(g_synth, "/sf.sf2", 1);
    return g_sfont_id != FLUID_FAILED ? 1 : 0;
}
