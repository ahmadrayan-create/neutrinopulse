# NeutrinoPulse Studio — QNX SDP 8.0 CMake Cross-Compilation Toolchain
set(CMAKE_SYSTEM_NAME QNX)
set(QNX_ARCH "aarch64le" CACHE STRING "QNX target architecture (x86_64 or aarch64le)")

if(QNX_ARCH STREQUAL "x86_64")
  set(CMAKE_SYSTEM_PROCESSOR x86_64)
  set(QCC_VARIANT "-Vgcc_ntox86_64")
elseif(QNX_ARCH STREQUAL "aarch64le")
  set(CMAKE_SYSTEM_PROCESSOR aarch64)
  set(QCC_VARIANT "-Vgcc_ntoaarch64le")
else()
  message(FATAL_ERROR "Unsupported QNX_ARCH: ${QNX_ARCH}")
endif()

set(CMAKE_C_COMPILER   qcc)
set(CMAKE_CXX_COMPILER q++)

set(CMAKE_C_FLAGS_INIT   "${QCC_VARIANT} -Wall -O2 -g")
set(CMAKE_CXX_FLAGS_INIT "${QCC_VARIANT} -Wall -O2 -g")

set(CMAKE_FIND_ROOT_PATH $ENV{QNX_TARGET}/${QNX_ARCH})
set(CMAKE_FIND_ROOT_PATH_MODE_PROGRAM NEVER)
set(CMAKE_FIND_ROOT_PATH_MODE_LIBRARY ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_INCLUDE ONLY)
