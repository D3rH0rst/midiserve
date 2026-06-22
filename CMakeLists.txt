cmake_minimum_required(VERSION 3.15)

#cmake_policy(SET CMP0091 NEW)
#set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>DLL")


project(midiserve)

add_executable(midiserve_client client/src/main.c)
add_executable(midiserve_server
    server/src/main.c
    server/vendor/mongoose.c
)

# ── FluidSynth WASM synth (requires Emscripten SDK in PATH) ──────────────────
# Build manually: cmake --build <builddir> --target wasm_synth
#
# Produces frontend/public/synth.js + synth.wasm + synth.worker.js
# Serving those files requires COOP/COEP headers (see frontend/vite.config.ts).
find_program(EMCMAKE emcmake)
find_program(EMCC    emcc)

if(EMCMAKE AND EMCC)
    set(_FS_SRC  "${CMAKE_SOURCE_DIR}/fluidsynth-wasm")
    set(_FS_BIN  "${CMAKE_BINARY_DIR}/fluidsynth-wasm")
    set(_SYNTH_C "${CMAKE_SOURCE_DIR}/wasm/midiserve_synth.c")
    set(_PUB     "${CMAKE_SOURCE_DIR}/frontend/public")

    add_custom_target(wasm_synth
        COMMAND "${EMCMAKE}" cmake "${_FS_SRC}"
            -B "${_FS_BIN}"
            -G Ninja
            -DCMAKE_BUILD_TYPE=MinSizeRel
            -DBUILD_SHARED_LIBS=OFF
            -Dosal=cpp11
            "-DCMAKE_C_FLAGS=-pthread"
            "-DCMAKE_CXX_FLAGS=-pthread"
            -Denable-alsa=OFF
            -Denable-jack=OFF
            -Denable-pulseaudio=OFF
            -Denable-pipewire=OFF
            -Denable-oss=OFF
            -Denable-dsound=OFF
            -Denable-wasapi=OFF
            -Denable-waveout=OFF
            -Denable-winmidi=OFF
            -Denable-sdl3=OFF
            -Denable-portaudio=OFF
            -Denable-aufile=OFF
            -Denable-dbus=OFF
            -Denable-ladspa=OFF
            -Denable-libinstpatch=OFF
            -Denable-libsndfile=OFF
            -Denable-readline=OFF
            -Denable-network=OFF
            -Denable-ipv6=OFF
            -Denable-midishare=OFF
            -Denable-native-dls=OFF
            -Denable-signalsmith=OFF
            -Denable-openmp=OFF
            -Denable-threads=OFF
            -Denable-openal=ON
        COMMAND cmake --build "${_FS_BIN}" --target libfluidsynth
        COMMAND "${EMCC}" "${_SYNTH_C}"
            "${_FS_BIN}/src/libfluidsynth.a"
            "-I${_FS_BIN}/include"
            "-I${_FS_SRC}/include"
            -pthread
            -sUSE_PTHREADS=1
            -sPTHREAD_POOL_SIZE=2
            -sALLOW_MEMORY_GROWTH=1
            -sMODULARIZE=1
            -sEXPORT_NAME=createFluidSynth
            -sEXPORT_ES6=1
            "-sEXPORTED_RUNTIME_METHODS=['FS','callMain']"
            "-sEXPORTED_FUNCTIONS=['_main','_synth_send_midi','_synth_load_sf2']"
            -sFORCE_FILESYSTEM=1
            -sEXIT_RUNTIME=0
            -lopenal
            -O2
            -o "${_PUB}/synth.js"
        WORKING_DIRECTORY "${CMAKE_SOURCE_DIR}"
        COMMENT "Building FluidSynth WASM synth"
    )
else()
    message(STATUS "Emscripten not found — wasm_synth target unavailable (activate EMSDK and re-run CMake)")
endif()

target_include_directories(midiserve_client PRIVATE
    ${CMAKE_SOURCE_DIR}/shared
    ${CMAKE_SOURCE_DIR}/client/src
)
target_include_directories(midiserve_server PRIVATE
    ${CMAKE_SOURCE_DIR}/shared
    server/vendor
)

if(WIN32)
    target_sources(midiserve_client PRIVATE client/src/midi_win.c)
    target_link_libraries(midiserve_client PRIVATE ws2_32 winmm)
    target_link_libraries(midiserve_server PRIVATE ws2_32)
elseif(APPLE)
    target_sources(midiserve_client PRIVATE client/src/midi_macos.c)
elseif(UNIX)
    target_sources(midiserve_client PRIVATE client/src/midi_linux.c)
endif()
