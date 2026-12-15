cmake_minimum_required(VERSION 3.16)
project(neutrinopulse_qnx8 C)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)

add_executable(neutrino_ipc_server src/neutrino_ipc_server.c)
add_executable(neutrino_ipc_client src/neutrino_ipc_client.c)

install(TARGETS neutrino_ipc_server neutrino_ipc_client RUNTIME DESTINATION bin)
