cmake_minimum_required(VERSION 3.15)

#cmake_policy(SET CMP0091 NEW)
#set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>DLL")


project(midiserve)

add_executable(midiserve_client client/src/main.c)
add_executable(midiserve_server
    server/src/main.c
    server/vendor/mongoose.c
)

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
