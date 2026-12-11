"""Truck and lamp overrides; executed with the shared asset-builder helpers."""


def lamp():
    r = new_asset('lamp', 'lamp_mat')
    lathe('fat_blue_base', [(.05, 0), (.17, .008), (.235, .035),
                          (.25, .08), (.235, .135), (.18, .175),
                          (.065, .19)], 'blue', r, steps=16)
    lathe('stem_collar', [(.062, .165), (.064, .19), (.045, .215)],
          'blue_dark', r, pos=(0, -.12, 0), steps=16)
    lathe('slender_stem', [(.028, .19), (.028, .67)],
          'blue_dark', r, pos=(0, -.12, 0), steps=16)
    neck = lathe('offset_neck', [(.024, -.09), (.024, .09)],
                 'blue_dark', r, pos=(0, -.035, .665), steps=16)
    neck.rotation_euler.x = math.pi / 2
    lathe('inside_shade_support',[(.018,.665),(.018,.884)],
          'blue_dark',r,pos=(0,.045,0),steps=12)
    # The profile starts at the inside ceiling and ends at the closed crown.
    # Separate the shade and stem in depth for the game's high camera angle.
    lathe('downward_bell_shade', [(.00255, .8753), (.102, .8753), (.136, .8623),
                                (.2635, .6909), (.2771, .6682), (.2941, .66),
                                (.30345, .6703), (.3009, .6874), (.17425, .8726),
                                (.1496, .8904), (.10625, .90), (.00255, .90)],
          'blue', r, pos=(0, .13, 0), steps=16)
    lathe('bulb_socket', [(.038, .73), (.049, .76), (.049, .81)],
          'cream', r, pos=(0, .13, 0), steps=16)
    ellipsoid('warm_bulb', (0, .13, .715), (.115, .115, .145),
              'light', r, segments=12, rings=6)
    empty('top_socket', r, (0, .13, .90))


def union_parts(objects,name):
    base=objects[0]
    for operand in objects[1:]:
        bpy.context.view_layer.objects.active=base
        mod=base.modifiers.new('Closed cargo joint','BOOLEAN')
        mod.operation='UNION'; mod.solver='EXACT'; mod.object=operand
        bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.data.objects.remove(operand,do_unlink=True)
    base.name=name
    return base


def truck():
    r = new_asset('truck', 'truck_mat')
    cab = empty('cab_assembly', r, (2.2085, 1.08, 0))
    cab.rotation_euler.z = -math.pi / 2
    cab.scale = (1, .45, .76)
    cube('cargo_chassis', (0, -.44, .32), (4.62, 1.95, .28),
         'mint_dark', r, .10, 3)
    cube('cab_chassis', (1.55, 1.62, .30), (2.04, 2.48, .24),
         'mint_dark', cab, .08, 2)

    # Closed box shell. The low loading sill preserves the seven visible bays.
    fixed=[bpy.context.scene.objects['cargo_chassis']]
    for x in [-2.19, 2.19]:
        fixed.append(cube('cargo_side_wall', (x, -.47, 1.015), (.22, 1.82, 1.21),
             'mint', r, .075, 3))
    fixed.append(cube('cargo_front_wall', (0, .35, 1.015), (4.42, .18, 1.21),
         'mint_dark', r, .065, 2))
    union_parts(fixed,'cargo_closed_body')
    near = empty('cargo_near_wall', r)
    cube('loading_sill', (0, -1.30, .475), (4.42, .20, .15),
         'mint', near, .045, 2)
    roof = empty('cargo_roof', r)
    # The gameplay cutaway hides the top and the loading-side upper wall.
    roof_top=cube('complete_cargo_roof', (0, -.47, 1.69), (4.62, 1.98, .18),
         'mint', roof, .075, 3)
    roof_side=cube('loading_upper_wall', (0, -1.28, 1.075), (4.42, .20, 1.09),
         'mint', roof, .045, 2)
    union_parts([roof_top,roof_side],'roof_closed_body')

    for i in range(7):
        x = (i - 3) * .6
        cube('tray', (x, -.50, .395), (.49, 1.19, .104),
             'seat', r, .035, 2)
        cube('tray_inset', (x, -.50, .438), (.42, 1.06, .024),
             'mint_inner', r, .020, 2)
        empty('slot_' + str(i), r, (x, -.50, .45))
    for i in range(6):
        cube('round_divider', ((i - 2.5) * .6, -.50, .79),
             (.073, 1.27, .70), 'mint_dark', r, .034, 2)

    # The complete cab rotates together to face +X beside the cargo box.
    # Its former local centre (1.55, 1.27) becomes (2.78, -.47),
    # keeping the bonnet out of the room behind the loading area.
    cube('cab_lower_body', (1.55, 1.34, .77), (1.90, 1.91, .95),
         'mint', cab, .19, 3)
    cube('cab_upper_body', (1.55, 1.27, 1.43), (1.90, 1.60, .85),
         'mint', cab, .16, 3)
    cube('cab_roof', (1.55, 1.27, 1.875), (2.02, 1.73, .17),
         'mint', cab, .075, 3)
    cube('bonnet', (1.55, 2.31, .80), (1.91, .88, .54),
         'mint', cab, .14, 3)
    cube('front_windscreen', (1.55, 2.077, 1.48), (1.55, .032, .56),
         'truck_glass', cab, .060, 3)
    cube('rear_cab_glass', (1.55, .454, 1.53), (1.47, .030, .46),
         'truck_glass', cab, .050, 2)
    for x in [.585, 2.515]:
        cube('side_window', (x, 1.29, 1.48), (.032, 1.22, .55),
             'truck_glass', cab, .050, 3)
        cube('window_pillar', (x, 1.28, 1.49), (.044, .075, .59),
             'mint', cab, .016, 2)
        cube('door_panel', (x, 1.23, .92), (.025, 1.12, .42),
             'mint_dark', cab, .035, 2)
        cube('door_handle', (x + (.019 if x > 1.55 else -.019), .91, 1.07),
             (.035, .20, .045), 'cream', cab, .015, 2)
        cube('cab_step', (x, 1.30, .40), (.21, .94, .10),
             'mint_dark', cab, .035, 2)
    for x, sx in [(.45, -1), (2.65, 1)]:
        cube('mirror_arm', (x, 1.84, 1.43), (.26, .055, .055),
             'mint_dark', cab, .020, 2)
        cube('side_mirror', (x + sx * .06, 1.84, 1.54), (.12, .18, .28),
             'truck_glass', cab, .045, 2)
    cube('front_bumper', (1.55, 2.77, .41), (2.08, .18, .22),
         'mint_dark', cab, .065, 2)
    cube('front_grille', (1.55, 2.759, .67), (.69, .030, .19),
         'mint_dark', cab, .045, 2)
    for x in [.95, 2.15]:
        cube('headlight', (x, 2.758, .79), (.36, .035, .23),
             'light', cab, .060, 3)

    cube('rear_bumper', (0, -1.39, .27), (4.61, .18, .20),
         'mint_dark', r, .065, 2)
    for x in [-1.98, 1.98]:
        cube('tail_light', (x, -1.397, .48), (.26, .045, .14),
             'tail_red', r, .035, 2)
        cube('reverse_light', (x + (.19 if x < 0 else -.19), -1.398, .48),
             (.075, .046, .12), 'cream', r, .020, 2)
    cube('rear_plate', (0, -1.487, .27), (.54, .022, .115),
         'label', r, .020, 2)

    for x, y, front in [(-1.50, -1.38, False), (-1.50, .40, False),
                        (.57, 2.14, True), (2.53, 2.14, True)]:
        wheel_parent = cab if front else r
        tire = lathe('rubber_wheel', [(.20, -.115), (.29, -.085),
                                    (.315, -.025), (.315, .025),
                                    (.29, .085), (.20, .115)],
                     'rubber', wheel_parent, (x, y, .315), steps=20)
        hub = lathe('wheel_hub', [(.115, -.122), (.145, -.105),
                                  (.145, .105), (.115, .122)],
                    'hub', wheel_parent, (x, y, .315), steps=16)
        if front:
            tire.rotation_euler.y = hub.rotation_euler.y = math.pi / 2
            # Keep circular front wheels under the compact cab's proportions.
            tire.scale.y = hub.scale.y = .76 / .45
        else:
            tire.rotation_euler.x = hub.rotation_euler.x = math.pi / 2
        cube('wheel_arch_lip', (x, y, .655),
             (.18, .83, .14) if front else (.83, .18, .14),
             'mint_dark', wheel_parent, .060, 2)

    g = empty('tailgate_ext', r)
    cube('fold_out_platform', (0, -1.68, .34), (1.15, .79, .12),
         'mint_dark', g, .055, 3)
    empty('slot_7', r, (0, -1.685, .40))
