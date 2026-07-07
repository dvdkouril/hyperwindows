# HyperWindow: the technique

*Not quite a paper, but something like that: describing the general technique.*

## Introduction
Biological structures that contribute to processes behind live organisms often
have a significant feature: they are three-dimensional (3D) structures that
are, however, built by a polymer of linearly connected components. Two such
structures are **proteins** and **chromatin**.

Proteins = chains of aminoacids that fold in 3D space. Chromatin = DNA wound
around histones to compact the carrier of genetic information into cell
nucleus.

This document describes a general visualization and interaction technique, called HyperWindows.

## HyperWindows: The Method
The core idea behind HyperWindows consists of a small number of contraints:
- a single canvas contains one or more 3D models
- each 3D model can be interacted with locally
    - for example, using the typical orbiting interaction within a neighborhood
      area around the 3D model rotates only that model, other models in the
      canvas stay the same.
    - same for zooming: the "active" model (determined by the position of the
      cursor) is scaled up or down
- the layout of the models is automatically recalculated so that the 3D models
  are not overlapping
